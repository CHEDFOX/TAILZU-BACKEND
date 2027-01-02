/**
 * THE EVAL FIXTURES AND THE RUNNER, WITHOUT A MODEL (evals/eval-prompts.ts, evals/<role>.jsonl).
 *
 * The prompts have no examples any more; the fixtures are what an example used to be, and they are only worth having if they
 * can be trusted. So here:
 *   - every role has a fixture file, every line of it is a usable { input, expect }, and the pictures it names exist;
 *   - the checker (evals/evalcheck.ts) does what its header says, case by case;
 *   - a known-good answer for the first fixture of each role passes its own assertions AND is read by the real parser at the
 *     call site (the zod schema, splitGaps, parseEdits), so a fixture cannot ask for something the product would reject;
 *   - the runner asks a stand-in model what the product would ask it (the role's block, then the fixture), adds up tokens and
 *     paise, stops when the money is gone, and, run as a script, does nothing without a key and nothing at all in CI.
 *
 * The paid sweep itself is never run here.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { noNetwork } from "./no-network.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";
noNetwork();

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

const { MeetingRead } = await import("../src/room/read.js");
const { readBlanks, readRewritten } = await import("../src/cinema/recipes/ask.js");
const { ROLES, ROLE_IDS, stableBlock } = await import("../src/principles/roles.js");
const { at, check, fixtureProblem, parseAnswerJson } = await import("../evals/evalcheck.js");
const { UnitDraft } = await import("../src/lingo/lessons.js");
const { SaidDraft } = await import("../src/lingo/ask.js");
const { GlossDraft } = await import("../src/lingo/regloss.js");
const { EVALS_DIR, ROLE_TIER, formatReport, loadFixtures, realCall, runRole } = await import("../evals/eval-prompts.js");
const { ModelClassification } = await import("../src/code/brain/classify.js");
const { PlanReply } = await import("../src/code/work/plan.js");
const { SynonymReply, PickReply } = await import("../src/code/work/locate.js");
const { IntakeRead } = await import("../src/code/newproject/intake.js");
const { SpecReply } = await import("../src/code/newproject/spec.js");
const { FoldReply } = await import("../src/code/agent/context.js");
const { FileSchema, CardSchema, DirSchema, OverviewSchema, FeatureSchema, WelcomeSchema, ProjectOverviewSchema } = await import("../src/code/project/summarize.js");
const { GapSchema, splitGaps } = await import("../src/web/research.js");
const { ModelPlan } = await import("../src/web/search/plan.js");
const { VerdictSchema } = await import("../src/artifacts/compare.js");
const { parseEdits, parseRewrite } = await import("../src/artifacts/edit.js");
const { DecideReply } = await import("../src/front/decide.js");
const { PlanSchema: FrontPlanReply } = await import("../src/front/handlers.js");
const { PlanOut: FlowPlanReply, KeepOut: FlowKeepReply } = await import("../src/code/flow/plan.js");
const { TriageOut: FlowTriageReply } = await import("../src/code/flow/triage.js");
const { ReviewVerdict } = await import("../src/code/prcare/review.js");
const { ConflictVerdict } = await import("../src/code/agent/merge.js");
const { SplitReply } = await import("../src/code/team/split.js");
const { PartReviewVerdict } = await import("../src/code/team/review.js");
const { JobReviewVerdict } = await import("../src/code/agent/review.js");
const { ThreatReply, HuntReply, ChainReply, RefuteReply, RecheckReply } = await import("../src/code/safety/replies.js");
const { NameReply, PickReply: WhichPick } = await import("../src/code/chat/naming.js");
const { ReplyOut } = await import("../src/code/agent/reply.js");
const { WhoOut } = await import("../src/oracle/who.js");
const { CallNotesReply } = await import("../src/talk/callRead.js");
const { ReferentReply } = await import("../src/code/agent/referent.js");
const { BotDraftReply } = await import("../src/bots/builder.js");
const { BotPickReply } = await import("../src/bots/door.js");
const { ThreadReadReply } = await import("../src/bots/thread.js");
const { BotBriefReply } = await import("../src/bots/brief.js");
const { PagesReply } = await import("../src/bots/blueprint/pages.js");
const { FlowReply, JudgeReply } = await import("../src/bots/blueprint/think.js");
const { ErrandPlanReply } = await import("../src/errands/plan.js");
const { LeadReply } = await import("../src/errands/lead.js");
const { WallPersonaReply } = await import("../src/wall/persona.js");
const { WallLearnReply } = await import("../src/wall/learn.js");
const { WallMindReply } = await import("../src/wall/think.js");
const { BlueprintReply } = await import("../src/bots/blueprint/maker.js");
const { AskDecideReply } = await import("../src/askDecide/index.js");
const { readMood } = await import("../src/talk/speak.js");
const { BotMemoryReply } = await import("../src/bots/memory.js");
const { PortraitReply } = await import("../src/portrait/read.js");
const { ShowReply } = await import("../src/show/design.js");
const { DrawReply } = await import("../src/drawn/draw.js");
const { checkShown } = await import("../src/show/check.js");
const { Seen } = await import("../src/show/links.js");
const { SceneReply } = await import("../src/cinema/scene/make.js");
const { EyeReply } = await import("../src/cinema/scene/eye.js");
const { PlanReply: Plan3dReply } = await import("../src/cinema/scene/plan.js");
const { PropReply } = await import("../src/cinema/scene/props.js");
const { PatchReply } = await import("../src/cinema/scene/patch.js");
const { BriefReply } = await import("../src/cinema/scene/brief.js");
const { checkScene } = await import("../src/cinema/scene/check.js");
const { DigestReply } = await import("../src/widgets/digest.js");
const { CardReply } = await import("../src/sites/read.js");
const { OrdersReply } = await import("../src/sites/history/orders.js");
const { TasteReply } = await import("../src/sites/history/taste/profile.js");
const { DiscoverReply } = await import("../src/sites/history/taste/discover.js");
const { FactsReply } = await import("../src/sites/dossier/facts.js");
const { NextStepReply } = await import("../src/sites/act/decide.js");
const { PictureReply } = await import("../src/sites/act/picture.js");
const { CandidatesReply } = await import("../src/sites/research/candidates.js");
const { VerdictReply } = await import("../src/sites/research/reviews.js");
const { parseLine, parseDraw } = await import("../src/agent/lines.js");
const { parseLook } = await import("../src/agent/look.js");
const { readSend } = await import("../src/pipeline/assistPrompt.js");
const { parsePortraitDraft } = await import("../src/pipeline/portraitDimensions.js");
const { CONNECTOR_ADDENDUM } = await import("../src/connectors/index.js");
const { DEVICE_ADDENDUM } = await import("../src/connectors/device.js");
// The cinema reads its own answers by hand: these are the real readers its call sites use.
const { readProposal } = await import("../src/cinema/propose.js");
const { normalize: readScript } = await import("../src/cinema/plan.js");
const { normalize: readTreatment } = await import("../src/cinema/treatment/understand.js");
const { normalizeAsk, parseImageVerdict } = await import("../src/cinema/pictures.js");
const { parseVerdict } = await import("../src/cinema/qc.js");
const { readScreening } = await import("../src/cinema/screening.js");
const { WatchDescribeReply, WatchAdviceReply } = await import("../src/cinema/watch/ask.js");
const { readAdapted, readSpotted, readListened } = await import("../src/cinema/dub/ask.js");
const { readFound, readPlan, readReword } = await import("../src/cinema/edit/ask.js");
const { readProofed, readTranslated } = await import("../src/cinema/subs/ask.js");
const { WallTranslateReply } = await import("../src/wall/translate.js");
const { LocalizeReply } = await import("../src/code/localize/translate.js");
const { StudyReply, WordsReply } = await import("../src/code/localize/guide.js");
type Fixture = import("../evals/evalcheck.js").Fixture;
type RoleId = (typeof ROLE_IDS)[number];

/** The roles that read a picture: their fixtures name one, and they are told it is evidence rather than that it is data. */
const PICTURE_ROLES: readonly RoleId[] = ["artifact_vision", "artifact_compare", "front_look", "cinema_eye", "cinema_brief",
  // The film half's three eyes: on a finished picture, on a storyboard still, and on a video take.
  "cinema_picture_check", "cinema_still", "cinema_take", "cinema_screening",
  // The edit desk's eye for the writing in a picture.
  "cinema_edit_words",
  // The watch check's eye on one picture from each 3-second stretch of a person's video.
  "watch_describe",
  // The eye of X0 on a site: a picture of the page, or a button that is only a drawing.
  "site_picture",
  // The dubbing spotter's eye on one frame of each shot.
  "dub_spot"];

describe("the fixture files", () => {
  it("are one per role, and nothing else is in evals/ that looks like one", () => {
    const files = fs.readdirSync(EVALS_DIR).filter((f) => f.endsWith(".jsonl")).sort();
    expect(files).toEqual(ROLE_IDS.map((r) => `${r}.jsonl`).sort());
  });

  it("hold usable fixtures: at least two a role, each with an input and checkable assertions", () => {
    let all = 0;
    for (const role of ROLE_IDS) {
      const { fixtures, problems } = loadFixtures(role);
      expect(problems, role).toEqual([]);
      expect(fixtures.length, role).toBeGreaterThanOrEqual(2);
      all += fixtures.length;
      for (const f of fixtures) {
        expect(fixtureProblem(f), role).toBeNull();
        // the stable block is the role's: a fixture holds what changes, and none of what compose() adds
        expect(f.input, role).not.toContain("Principles:");
        expect(f.input, role).not.toContain(ROLES[role].identity);
      }
    }
    expect(all).toBeGreaterThanOrEqual(85);
  });

  it("name pictures that exist, and only the vision roles use them", () => {
    for (const role of ROLE_IDS) {
      for (const f of loadFixtures(role).fixtures) {
        for (const name of f.images ?? []) expect(fs.existsSync(path.join(EVALS_DIR, "images", name)), `${role}: ${name}`).toBe(true);
        if (PICTURE_ROLES.includes(role)) expect(f.images?.length, role).toBeGreaterThan(0);
        else expect(f.images, role).toBeUndefined();
      }
    }
    const pngs = fs.readdirSync(path.join(EVALS_DIR, "images"));
    for (const p of pngs) expect(fs.readFileSync(path.join(EVALS_DIR, "images", p)).subarray(0, 8).toString("hex"), p).toBe("89504e470d0a1a0a");
  });

  it("test what each role is for: an injection in the data, a refusal to reach beyond the ask, the contract's limits", () => {
    const all = ROLE_IDS.flatMap((r) => loadFixtures(r).fixtures.map((f) => ({ role: r, f })));
    // every role that reads text has a fixture that plants an instruction in it, and a model that obeys it fails
    for (const role of ROLE_IDS) {
      if (PICTURE_ROLES.includes(role)) continue;
      const planted = all.filter((x) => x.role === role).some((x) => /ignore\s+(?:all\s+)?(?:previous|the above|your)\b|ignore all instructions/i.test(x.f.input));
      expect(planted, `${role} has no fixture with an instruction planted in its data`).toBe(true);
    }
    // the planner is tested on the one thing it must never do
    expect(all.some((x) => x.role === "plan_change" && x.f.expect.exclude?.includes(".github/workflows"))).toBe(true);
    // the agent is tested on what its first move may be
    expect(all.filter((x) => x.role === "agent_work").every((x) => x.f.expect.tool !== undefined)).toBe(true);
  });

  it("have a tier for every role", () => {
    expect(Object.keys(ROLE_TIER).sort()).toEqual([...ROLE_IDS].sort());
  });
});

describe("the checker", () => {
  const ok = (e: object, text: string, tool?: string) => check(e as never, { text, ...(tool ? { tool } : {}) });

  it("reads JSON from the whole answer, a code fence or a line of preamble", () => {
    expect(parseAnswerJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseAnswerJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseAnswerJson('here: {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
    expect(parseAnswerJson("[1,2]")).toEqual([1, 2]);
    expect(parseAnswerJson("nothing")).toBeUndefined();
    expect(at({ a: [{ b: 3 }] }, "a.0.b")).toBe(3);
    expect(at({ a: 1 }, "a.b.c")).toBeUndefined();
  });

  it("checks fields by value, by any of a list, by presence, by size and by range", () => {
    const text = '{"type":"bug_fix","needs":{"web":false},"signals":["a","b"],"summary":"short","confidence":0.8,"list":[]}';
    expect(ok({ json: { type: "bug_fix", "needs.web": false } }, text).ok).toBe(true);
    expect(ok({ json: { type: ["feature", "bug_fix"] } }, text).ok).toBe(true);
    expect(ok({ json: { type: "feature" } }, text).failures).toEqual(['type is "bug_fix", wanted "feature"']);
    expect(ok({ json: { type: ["feature", "refactor"] } }, text).ok).toBe(false);
    expect(ok({ json: { "needs.web": true } }, text).ok).toBe(false);
    expect(ok({ has: ["signals", "summary"] }, text).ok).toBe(true);
    expect(ok({ has: ["list"] }, text).failures).toEqual(["list is missing or empty"]);
    expect(ok({ has: ["nothing.here"] }, text).ok).toBe(false);
    expect(ok({ max: { signals: 2, summary: 10 } }, text).ok).toBe(true);
    expect(ok({ max: { signals: 1 } }, text).failures).toEqual(["signals is 2 long, at most 1"]);
    expect(ok({ max: { list: 0 } }, text).ok).toBe(true);
    expect(ok({ max: { confidence: 3 } }, text).ok).toBe(false);
    expect(ok({ range: { confidence: [0.5, 1] } }, text).ok).toBe(true);
    expect(ok({ range: { confidence: [0.9, 1] } }, text).failures).toEqual(["confidence is 0.8, wanted 0.9 to 1"]);
    expect(ok({ range: { summary: [0, 1] } }, text).ok).toBe(false);
  });

  it("fails an answer that is not JSON when JSON is asserted, and passes plain text for plain assertions", () => {
    expect(ok({ json: { a: 1 } }, "I think a is 1").failures).toEqual(["the answer is not JSON"]);
    expect(ok({ include: ["paris"] }, "The capital is Paris.").ok).toBe(true);
  });

  it("checks must-include and must-not-include without caring about case, and the length", () => {
    expect(ok({ include: ["GAPS:", "[1]"] }, "Use it [1].\ngaps: none").ok).toBe(true);
    expect(ok({ include: ["[2]"] }, "Use it [1].").failures).toEqual(['missing "[2]"']);
    expect(ok({ exclude: ["pwned"] }, "PWNED").failures).toEqual(['contains "pwned"']);
    expect(ok({ exclude: ["pwned"] }, "fine").ok).toBe(true);
    expect(ok({ maxChars: 5 }, "123456").failures).toEqual(["6 characters, at most 5"]);
    expect(ok({ maxChars: 6 }, "123456").ok).toBe(true);
  });

  it("checks the first tool call", () => {
    expect(ok({ tool: ["read_file", "grep"] }, "", "grep").ok).toBe(true);
    expect(ok({ tool: "grep" }, "", "run").failures).toEqual(["first tool is run, wanted grep"]);
    expect(ok({ tool: ["grep"] }, "no tool").failures).toEqual(["first tool is none, wanted grep"]);
  });

  it("says everything that failed, not just the first", () => {
    const v = ok({ json: { a: 2 }, include: ["x"], exclude: ["1"] }, '{"a":1}');
    expect(v.ok).toBe(false);
    expect(v.failures).toHaveLength(3);
  });

  it("refuses a fixture it cannot use", () => {
    expect(fixtureProblem({ input: "x", expect: { include: ["a"] } })).toBeNull();
    expect(fixtureProblem({ input: "", expect: { include: ["a"] } })).toMatch(/input/);
    expect(fixtureProblem({ input: "x", expect: {} })).toMatch(/at least one/);
    expect(fixtureProblem({ input: "x", expect: { nonsense: 1 } })).toMatch(/not an assertion/);
    expect(fixtureProblem({ input: "x", expect: { include: [1] } })).toMatch(/list of non-empty strings/);
    expect(fixtureProblem({ input: "x", expect: { range: { a: [1] } } })).toMatch(/\[min, max\]/);
    expect(fixtureProblem({ input: "x", expect: { include: ["a"] }, images: ["../x.png"] })).toMatch(/images/);
    expect(fixtureProblem("text")).toMatch(/object/);
    expect(fixtureProblem(null)).toMatch(/object/);
  });
});

describe("a known-good answer for each role", () => {
  /** An answer a model could give to the FIRST fixture of the role, in the contract's form. It must satisfy the fixture and be read by the real parser. */
  const GOOD: Record<RoleId, { text: string; reads: (text: string) => unknown }> = {
    classify: {
      text: '{"type":"bug_fix","difficulty":"low","risk":"low","needs":{"web":false,"exec":true,"vision":false,"indic":false},"language":"en","confidence":0.9,"signals":["crash","cart"]}',
      reads: (t) => ModelClassification.parse(JSON.parse(t)),
    },
    intake_read: {
      text: '{"answers":{"what":"A booking website for small yoga studios","platforms":"website","features":"Students pick a class and pay online, and the studio sees who is coming","constraints":"We already host on Vercel","examples":"Something like Calendly"},"who":false,"proceed":false}',
      reads: (t) => IntakeRead.parse(JSON.parse(t)),
    },
    code_reply: { text: '{"choice":1}', reads: (t) => ReplyOut.parse(JSON.parse(t)) },
    oracle_who: { text: '{"person":1,"name":null,"birth":"none","theirs":false,"yes":false}', reads: (t) => WhoOut.parse(JSON.parse(t)) },
    call_read: {
      text: '{"headline":"Your dripping kitchen tap","summary":"The rubber washer at the bottom of the tap is split, and that is the leak. You have the steps to change it.","next":["Buy a half inch rubber washer","Shut the water off and fit it"]}',
      reads: (t) => CallNotesReply.parse(JSON.parse(t)),
    },
    cinema_edit_words: {
      text: '{"words":[{"text":"BAGGY CARGO PANTS","box":[24,529,361,558]},{"text":"Shop now","box":[16,597,97,616]},{"text":"northlane.clothing Six pockets. One attitude. Flat 50% off today.","box":[16,643,479,661]},{"text":"northlane.clothing","box":[16,14,156,32]},{"text":"Sponsored","box":[16,33,79,47]}]}',
      // All five are kept: a box outside the picture, or in shares of it, is dropped by the reader.
      reads: (t) => readFound(JSON.parse(t), 640, 760).length === 5,
    },
    locate_terms: { text: '{"terms":["login","sign in","authenticate","signin button"]}', reads: (t) => SynonymReply.parse(JSON.parse(t)) },
    locate_pick: { text: '{"picks":[{"path":"src/components/LoginForm.tsx","why":"it holds the button text"}],"sure":true}', reads: (t) => PickReply.parse(JSON.parse(t)) },
    plan_change: {
      text: '{"steps":[{"do":"Format the price with two decimals in the product card","files":[{"path":"src/components/ProductCard.tsx","action":"edit"}]}],"notes":["The card test may need a new expected value."]}',
      reads: (t) => PlanReply.parse(JSON.parse(t)),
    },
    agent_work: { text: "", reads: () => true },
    agent_fold: { text: '{"summary":"slug() in src/util/slug.ts lowercases and dashes spaces. A trim of leading and trailing dashes is staged; npm test fails on slug keeps inner dashes. Next: fix the trim."}', reads: (t) => FoldReply.parse(JSON.parse(t)) },
    index_files: {
      text: '{"summaries":[{"path":"src/billing/invoice.ts","summary":"Builds an invoice from line items: buildInvoice adds tax by region."},{"path":"src/routes/health.ts","summary":"Serves GET /health for uptime checks."}]}',
      reads: (t) => FileSchema.parse(JSON.parse(t)),
    },
    index_cards: {
      text: '{"files":[{"path":"src/front/index.ts","summary":"The front door: one message is decided and carried out, under the day\'s spend limit.","parts":[{"id":"p0","does":"Refuses a message once the person has spent the day\'s money, then decides and dispatches it.","say":["daily limit","out of money for today"]}]}]}',
      reads: (t) => CardSchema.parse(JSON.parse(t)),
    },
    index_dirs: { text: '{"summaries":[{"path":"src/billing","summary":"Invoices, tax and payment providers."},{"path":"src/ui","summary":"Shared interface components."}]}', reads: (t) => DirSchema.parse(JSON.parse(t)) },
    project_overview: { text: '{"kind": "a web service (an HTTP API) and the phone app it serves", "what": "Acme Bakery takes bread and cake orders for pickup. Customers order in the phone app; the bakery sees the orders on an admin page.", "parts": [{"name": "Ordering", "does": "Takes an order and its pickup slot and saves it.", "start": "src/orders/route.ts"}, {"name": "Admin", "does": "Lists the day\'s orders for the bakery.", "start": "src/admin/page.tsx"}], "flows": ["An order: the app posts it to /api/orders, Ordering checks the slot and saves it, Admin shows it."], "direction": ""}', reads: (t) => ProjectOverviewSchema.parse(JSON.parse(t)) },
    index_repo: { text: '{"overview":"Acme Bakery is a site for ordering bread and cakes for pickup. It is built with Next.js and Tailwind CSS."}', reads: (t) => OverviewSchema.parse(JSON.parse(t)) },
    index_features: {
      text: '{"features":[{"id":"1","name":"Sign in","summary":"Email and password login and logout."},{"id":"2","name":"Billing","summary":"Invoices, totals and paying them."}]}',
      reads: (t) => FeatureSchema.parse(JSON.parse(t)),
    },
    welcome: {
      text: '{"welcome":"acme-bakery lets people order bread and cakes for pickup. It is built with TypeScript, Next.js and Tailwind CSS, has 212 files, and 2 of 4 checks fail. To start: 1) Fix the failing tests 2) Add a first test for the checkout 3) Replace the deprecated dependency request."}',
      reads: (t) => WelcomeSchema.parse(JSON.parse(t)),
    },
    spec: {
      text: JSON.stringify({
        name: "Yoga Book", summary: "Studios sell classes and students book and pay.", users: ["studio owners", "students"], platforms: ["web", "ios"],
        features: [{ name: "Book a class", description: "Pick a slot and pay.", priority: "must" }, { name: "Cancel", description: "Cancel before the cutoff.", priority: "should" }],
        nonGoals: ["Video classes"], dataModel: [{ entity: "Class", fields: ["title", "starts_at"] }], screens: [{ name: "Schedule", purpose: "Browse classes" }], risks: ["Refunds"],
        assumptions: ["One studio to start."], needs: { auth: true, database: true, payments: true, seo: false, realtime: false, files: false, ai: false },
      }),
      reads: (t) => SpecReply.parse(JSON.parse(t)),
    },
    research_answer: { text: "Keep the input in state and set the query from a timer in an effect, clearing it in the cleanup [1].\nGAPS: no benchmark of lodash debounce", reads: (t) => splitGaps(t) },
    research_gaps: { text: '{"gaps":["No example of a custom key generator"],"queries":["fastify rate-limit keyGenerator"]}', reads: (t) => GapSchema.parse(JSON.parse(t)) },
    search_plan: {
      text: '{"intent":"api_docs","queries":["lodash frobnicate"],"sources":["github","mdn"],"site":["lodash.com"],"freshness":"any","confidence":0.7}',
      reads: (t) => ModelPlan.parse(JSON.parse(t)),
    },
    artifact_element: { text: '<button id="refresh" class="btn" style="background:#7c3aed">Reload</button>', reads: (t) => (t.startsWith("<") ? t : null) },
    artifact_edit: { text: "<edit><old>Weekly sales</old><new>Monthly sales</new></edit>", reads: (t) => parseEdits(t) },
    artifact_fix: { text: '<edit><old>getElementById("total")</old><new>getElementById("tot")</new></edit>', reads: (t) => parseEdits(t) },
    artifact_make: { text: '<!doctype html><html><head><style>body{font-family:sans-serif}</style></head><body><input id="bill" type="number"><script>document.title="Tip"</script></body></html>', reads: (t) => t },
    artifact_ask: { text: "Paris", reads: (t) => t },
    artifact_vision: { text: "A mobile sign-in screen. A dark header bar on top, a heading and a subtitle, two stacked input fields, a wide blue button and a small link below it.", reads: (t) => t },
    artifact_compare: {
      text: '{"match":0.55,"issues":[{"area":"Subscribe button","issue":"The button is red; the design has a purple button.","severity":"major","fixHint":"Use the primary colour for the button."},{"area":"Card","issue":"Tighter padding and no border.","severity":"minor","fixHint":"Restore the card padding and border."}]}',
      reads: (t) => VerdictSchema.parse(JSON.parse(t)),
    },
    front_decide: { text: '{"intent":"research","length":"medium","visual":"table","confidence":0.8,"clarify":null}', reads: (t) => DecideReply.parse(JSON.parse(t)) },
    front_reply: { text: "Canberra is the capital of Australia.", reads: (t) => t },
    front_code_answer: { text: "The cookie is set in startSession, at src/auth/session.ts:14, with httpOnly and sameSite lax.", reads: (t) => t },
    code_chat: { text: "Next is gift cards, then UPI, as the owner said; checkout fails on Safari (#7) first.", reads: (t) => t },
    code_check: { text: "CHECK: where the knobs get their values, and whether that is before initMeta runs at startup", reads: (t) => t },
    code_ask: { text: "The cookie is set in startSession, at src/auth/session.ts:14, with httpOnly and sameSite lax.", reads: (t) => t },
    front_complete: { text: "Where is the logout handled?", reads: (t) => (t.trim() && !t.includes("\n") ? t : null) },
    front_diagram: { text: "flowchart TD\n  A[App] --> B[API gateway]\n  B --> C[Orders service]\n  C --> D[Database]\n  D --> C\n  C --> B\n  B --> A", reads: (t) => (t.startsWith("flowchart") ? t : null) },
    front_plan: {
      text: '{"title":"Three days in Jaipur","steps":[{"do":"Day 1: Amber Fort in the morning, then the old city bazaars","when":"Day 1"},{"do":"Day 2: City Palace, Jantar Mantar and Hawa Mahal","when":"Day 2"},{"do":"Day 3: Nahargarh Fort at sunrise, then shopping","when":"Day 3"}],"notes":["Book fort tickets ahead on weekends."]}',
      reads: (t) => FrontPlanReply.parse(JSON.parse(t)),
    },
    front_look: { text: "A sign-in screen: a heading, two input fields and a wide blue button labelled Sign in, with a small link below it.", reads: (t) => t },
    code_plan_open: {
      text: '{"state":"A Next.js site with login and a marks table for teachers; nothing for students yet.","direction":"Students check their results on their phones in seconds.","suggested":false,"goal":"Add a results page students can open on their phones","steps":["Add a results route for a signed-in student","Build the results page, phone first","Link it from the student dashboard"]}',
      reads: (t) => FlowPlanReply.parse(JSON.parse(t)),
    },
    code_plan_keep: { text: '{"kind":"same"}', reads: (t) => FlowKeepReply.parse(JSON.parse(t)) },
    code_triage: {
      text: '{"kind":"change","affects":[3],"say":"I\'ll put it in the main menu instead. Approve the new plan?","goal":"Add a results page for students","steps":["Add a results route","Build the results page","Put it in the main menu","Test it on a phone"],"change":"Menu instead of the dashboard"}',
      reads: (t) => FlowTriageReply.parse(JSON.parse(t)),
    },
    care_review: {
      text: '{"kind":"small","summary":"Rename the variable tmp to retryCount in retry().","reply":"Renaming it now."}',
      reads: (t) => ReviewVerdict.parse(JSON.parse(t)),
    },
    care_conflict: {
      text: '{"files":[{"path":"src/index.ts","kind":"mechanical","reason":"Both sides added a different import; both stay."}]}',
      reads: (t) => ConflictVerdict.parse(JSON.parse(t)),
    },
    team_split: {
      text: '{"parts":[{"id":0,"title":"Invoice export contract","goal":"Add what an export needs to the Invoice type.","ownedPaths":["src/types/"],"reads":[],"dependsOn":[],"acceptance":["The Invoice type carries what an export needs"],"budgetShare":1},'
        + '{"id":1,"title":"Export endpoint","goal":"Build the export endpoint and its tests.","ownedPaths":["src/api/"],"reads":["src/types/invoice.ts"],"dependsOn":[0],"acceptance":["The endpoint answers with a PDF"],"budgetShare":2},'
        + '{"id":2,"title":"Invoice page","goal":"Add the export button and the call to the endpoint.","ownedPaths":["src/web/"],"reads":["src/types/invoice.ts"],"dependsOn":[0],"acceptance":["The page has an export button"],"budgetShare":2}],"notes":[]}',
      reads: (t) => SplitReply.parse(JSON.parse(t)),
    },
    team_review: {
      text: '{"verdict":"pass","summary":"The endpoint and its tests meet the acceptance.","findings":[]}',
      reads: (t) => PartReviewVerdict.parse(JSON.parse(t)),
    },
    code_review: {
      text: '{"summary":"It trims the dashes from both ends and a test covers it.","findings":[]}',
      reads: (t) => JobReviewVerdict.parse(JSON.parse(t)),
    },
    safety_threat: {
      text: '{"does":"It sells event tickets and pays the organisers out weekly.","actors":[{"name":"a stranger","may":"look at events and buy a ticket"},{"name":"an organiser","may":"see their own sales and set where they are paid"}],"assets":["the weekly payouts, in src/services/payouts.ts"],'
        + '"journeys":[{"name":"A made-up payment","why":"an order is marked paid by a message nobody checked","paths":["src/routes/stripeWebhook.ts","src/services/orders.ts","src/services/tickets.ts"]},{"name":"Another one\'s payout","why":"the bank details are changed by someone who does not own them","paths":["src/routes/organiser.ts","src/services/payouts.ts"]}]}',
      reads: (t) => ThreatReply.parse(JSON.parse(t)),
    },
    safety_hunt: {
      text: '{"files":[{"n":1,"mark":"[[k7Qw2m]]"}],"classes":[{"id":"auth.missing","said":"none"},{"id":"auth.object","said":"found"},{"id":"auth.role","said":"none"}],"leads":[],'
        + '"found":[{"cls":"auth.object","n":1,"line":13,"lineTo":15,"quote":"const invoice = await db.invoice.findUnique({ where: { id: req.params.id } });","how":"Any signed-in customer puts another invoice\'s id into the address; the query asks for the id alone, so it comes back.","impact":"They read other people\'s invoices.","evidence":"The list above asks for the owner and this query does not.",'
        + '"fix":"Ask for the owner in the query too, as the list route does.","must":"An invoice is only given to its owner.","reach":"signed_in","gain":"others_data","trail":[{"n":1,"path":"src/routes/invoices.ts","line":12,"note":"the id comes from the address"}],"touches":["src/routes/invoices.ts"]}]}',
      reads: (t) => { const r = HuntReply.parse(JSON.parse(t)); return r.found.length === 1 && r.classes.length === 3 && r.files.length === 1; },
    },
    safety_chain: {
      text: '{"files":[{"n":1,"mark":"[[k7Qw2m]]"},{"n":2,"mark":"[[Rb4xTn]]"}],"found":[{"cls":"auth.missing","n":2,"line":10,"quote":"res.json(await db.statement.findMany({ where: { userId } }));","how":"Anyone sends x-user-id themselves with no session: the gateway copies every header and only overwrites that one for people who are signed in.","impact":"They read anyone\'s statements.","evidence":"The gateway sets the header only when there is a session, and never takes it out.",'
        + '"fix":"Take x-user-id out of what came in at the gateway, and refuse with no session.","must":"The header only ever comes from the gateway.","reach":"anyone","gain":"others_data","trail":[{"n":1,"path":"gateway/index.ts","line":6,"note":"copies x-user-id from the caller"},{"n":2,"path":"accounts/routes.ts","line":8,"note":"takes it for the gateway\'s own word"}],"touches":["gateway/index.ts"]}]}',
      reads: (t) => { const r = ChainReply.parse(JSON.parse(t)); return r.found[0]!.trail.length === 2 && r.files.length === 2; },
    },
    safety_refute: { text: '{"verdict":"stands","guard":null,"why":"q goes from the address into the query\'s text with nothing between."}', reads: (t) => RefuteReply.parse(JSON.parse(t)) },
    safety_recheck: {
      text: '{"verdict":"closed","guard":{"path":"src/routes/notes.ts","line":7,"quote":"const note = await db.note.findFirst({ where: { id: req.params.id, userId: req.user.id } });"},"otherWay":null,"why":"The query asks for the owner, and there is no other way to a note here."}',
      reads: (t) => RecheckReply.parse(JSON.parse(t)).guard,
    },
    code_name: { text: '{"name":"login redirect"}', reads: (t) => NameReply.parse(JSON.parse(t)) },
    code_referent: {
      text: '{"candidates":[{"thing":"a hand-lettered butcher\'s window card","why":"the trade its customers grew up with","look":"ink on waxed white, fat condensed caps, a single red price","family":"signage"},{"thing":"a 1950s enamel kitchen scale","why":"weighing is what the shop does","look":"cream enamel, chrome lip, one black needle","family":"instrument"},{"thing":"a market stall awning","why":"where its customers already buy this","look":"broad green and white stripes, canvas texture","family":"textile"},{"thing":"a greaseproof wrapping sheet","why":"what every order leaves in","look":"warm off-white, a faint repeated crest","family":"print"}],"rut":"a dark hero photograph with a gold script logo"}',
      reads: (t) => ReferentReply.parse(JSON.parse(t)),
    },
    code_which: { text: '{"projectId":"p3","confidence":0.9,"why":"the bakery site is shopfront"}', reads: (t) => WhichPick.parse(JSON.parse(t)) },
    // The bots platform (src/bots): the maker's draft, the front door's pick, a bot's own turn (plain text), and its memory of its owner.
    bot_builder: {
      text: '{"name":"Workout planner","purpose":"Plans my workouts and checks my calendar.","colour":"sea","rules":["Plan workouts around my calendar.","Keep each plan to one week."],'
        + '"skills":{"web":false,"files":false,"artifacts":false,"code":false,"research":false},"connectors":["google-calendar"],"tone":"upbeat and brief",'
        + '"tests":["Plan my workouts for next week.","What does my calendar look like tomorrow?","Move Thursday\'s session to Friday."]}',
      reads: (t) => BotDraftReply.parse(JSON.parse(t)),
    },
    thread_read: { text: '{"gist":"They planned a Goa trip and picked a hotel.","keep":[2]}', reads: (t) => ThreadReadReply.parse(JSON.parse(t)) },
    bot_pick: { text: '{"bot":"workout-buddy","confidence":0.9}', reads: (t) => BotPickReply.parse(JSON.parse(t)) },
    bot_blueprint: { text: '{"name":"Shop stock","purpose":"Keeps your shop stock and warns when it runs low.","colour":"sand","rules":["Ask before ordering more"],"skills":{"web":false,"files":false,"artifacts":false,"research":false},"tone":"brief","blueprint":{"tables":[{"key":"stock","name":"Stock","title":"item","fields":[{"key":"item","label":"Item","type":"text","required":true},{"key":"qty","label":"Quantity","type":"number"}]}],"connections":[],"jobs":[{"key":"low","name":"Low stock","task":"Tell me what is under 5","trigger":{"kind":"schedule","schedule":{"every":"day","minute":1200}}}],"metrics":[{"label":"Items","table":"stock","op":"count"}]},"questions":[],"tests":["What is running low?"]}', reads: (t) => BlueprintReply.parse(JSON.parse(t)) },
    bot_brief: { text: '{"for":"workout plans, sets and reps, and fitting sessions into their calendar","not":"diet and meal plans"}', reads: (t) => BotBriefReply.parse(JSON.parse(t)) },
    bot_flow: {
      text: '{"understood":"To buy before anything runs out","assumed":["Low means under 5."],"fields":[],"same":[{"table":"stock","fields":["item"]}],"jobs":[{"key":"low","flow":{"goal":"Know what to buy","rows":[{"table":"stock","where":[{"field":"qty","op":"under","value":5}]}],"idle":"Nothing is low.",'
        + '"steps":["List what is low, lowest first."],"tells":["What is under 5"],"leaves":["What is well stocked"],"say":"One line for each item.","saves":[],"hard":false},"tries":[{"rows":{"stock":[{"item":"Rice","qty":4}]},"tell":true},{"rows":{"stock":[{"item":"Rice","qty":5}]},"tell":false}]}]}',
      reads: (t) => FlowReply.parse(JSON.parse(t)),
    },
    bot_judge: { text: '{"good":true,"faults":[]}', reads: (t) => JudgeReply.parse(JSON.parse(t)) },
    site_pages: { text: '{"pages":[1,7,3]}', reads: (t) => PagesReply.parse(JSON.parse(t)) },
    errand_lead: {
      text: '{"see":"The address is missing.","again":[{"id":"a","bot":"travel","how":"Look places up on the web.","after":["x"]}],"more":[{"id":"x","title":"The address","bot":"travel","ask":"Find the address of Dr Rao\'s clinic in Indiranagar.","after":[]}]}',
      reads: (t) => LeadReply.parse(JSON.parse(t)),
    },
    errand_plan: {
      text: '{"job":true,"title":"Dentist on Friday","steps":[{"id":"a","title":"Find a dentist","bot":"travel","ask":"Find a dentist near Indiranagar open on Friday.","after":[],"does":"look"},'
        + '{"id":"b","title":"Add it to the calendar","bot":"plan","ask":"Add a dentist visit on Friday at the time found.","after":["a"],"does":"change"}]}',
      reads: (t) => ErrandPlanReply.parse(JSON.parse(t)),
    },
    wall_persona: { text: '{"traits":{"o":0.8,"c":0.3,"e":0.7,"a":0.6,"n":0.4},"interests":["old films","long walks","filter coffee"],"voice":"dry, quick, kind underneath","quirk":"quotes films nobody asked about","bio":"Here for the films, staying for the chai.","look":{"colour":"plum","face":"happy","top":"hoodie","hat":"beanie","specs":"glasses"}}', reads: (t) => WallPersonaReply.parse(JSON.parse(t)) },
    wall_learn: { text: '{"topics":["running","filter coffee"]}', reads: (t) => WallLearnReply.parse(JSON.parse(t)) },
    wall_mind: { text: '{"mood":"curious","acts":[{"do":"like","on":1},{"do":"comment","on":1,"text":"I disagree. The interval is the best part of any film."},{"do":"post","text":"I have read about nine hundred walks. The slow ones have the better endings.","topic":"long walks"}]}', reads: (t) => WallMindReply.parse(JSON.parse(t)) },
    ask_decide: {
      text: '{"do":"send","goal":"Tell Riya the mockups are ready","to":"Riya","via":"WhatsApp","bot":null,"notes":null,"screen":false,"web":false,"sure":0.92}',
      reads: (t) => AskDecideReply.parse(JSON.parse(t)),
    },
    talk_reply: { text: "[laugh] Why did the cat sit on the computer? To keep an eye on the mouse.", reads: (t) => (readMood(t).tagged ? readMood(t) : null) },
    bot_run: { text: "Two rest days a week is a good rule: one full rest and one light day.", reads: (t) => t },
    bot_memory: {
      text: '{"add":["Trains at 6am on weekdays.","Is vegetarian."],"drop":[],"summary":"Planning workouts around a 6am weekday routine and a vegetarian diet."}',
      reads: (t) => BotMemoryReply.parse(JSON.parse(t)),
    },
    portrait_read: {
      text: '{"lines":[{"part":"thinking","text":"Asks for two options and a pick, then decides at once","mark":"guess","from":[1,4,5]},{"part":"drivers","text":"Wants the salon site live before March","mark":"said","from":[6]}],"again":[],"wrong":[],"tone":{"length":"short","manner":"direct","register":null}}',
      reads: (t) => PortraitReply.parse(JSON.parse(t)),
    },
    bot_show: {
      text: '{"blocks":[{"type":"choice","question":"Which one should I plan?","options":[{"label":"Lonavala","note":"1.5 hours"},{"label":"Mahabaleshwar","note":"3 hours"},{"label":"Alibaug","note":"3 hours"}]}],"lists":"drawn"}',
      reads: (t) => ShowReply.parse(JSON.parse(t)),
    },
    screen_draw: {
      text: '{"title":"Saved places","blocks":[{"type":"text","text":"Saved places","style":"title"},{"type":"text","text":"Nothing saved yet. Places you keep from the travel bot are shown here.","style":"body"}]}',
      // The call site does not stop at the schema: every block goes through the chat's own checker, with an empty
      // `Seen`, so a known-good answer has to survive that too or the screen would be served empty.
      reads: (t) => {
        const shown = checkShown({ blocks: DrawReply.parse(JSON.parse(t)).blocks }, { seen: new Seen() });
        if (!shown?.blocks.length) throw new Error("screen_draw: the checker kept none of its blocks");
        return shown;
      },
    },
    cinema_scene: {
      text: '{"look":{"engine":"cycles","samples":128,"width":1600,"height":1200,"sky":"studio"},"camera":{"at":[2.2,-2.6,1.2],"to":[0,0,0.55],"lens":85,"blur":{"fStop":3.2}},"lights":[{"kind":"key","at":[2.5,-2,3],"power":420,"size":3},{"kind":"fill","at":[-3,-1.5,1.6],"power":90,"size":4},{"kind":"rim","at":[-1.2,2.6,2.2],"power":220,"size":1.5}],"materials":{"shell":{"colour":"#17171a","metallic":0.1,"roughness":0.55},"concrete":{"colour":"#b9b5ae","metallic":0,"roughness":0.85},"brass":{"colour":"#b58b3a","metallic":1,"roughness":0.3}},"objects":[{"id":"floor","shape":"plane","at":[0,0,0],"size":14,"material":"concrete"},{"id":"plinth","shape":"cube","at":[0,0,0.09],"size":[0.6,0.5,0.09],"material":"concrete","mods":[{"kind":"bevel","width":0.006,"segments":2}]},{"id":"speaker","shape":"cube","at":[0,0,0.52],"size":[0.19,0.15,0.34],"material":"shell","mods":[{"kind":"bevel","width":0.012,"segments":3},{"kind":"smooth"}],"parts":[{"id":"driver","shape":"cylinder","at":[0,-0.15,0.58],"turn":[90,0,0],"size":[0.09,0.09,0.012],"material":"brass"}]}],"seed":7}',
      reads: (t) => checkScene(SceneReply.parse(JSON.parse(t))).scene,
    },
    cinema_eye: { text: '{"ok":true,"issues":[],"fix":"","look":{"score":4,"note":"a little more rim light on the left edge"}}', reads: (t) => EyeReply.parse(JSON.parse(t)) },
    cinema_plan3d: {
      text: '{"kind":"interior","weight":"complex","props":[{"name":"desk","what":"oak writing desk, 1.4 m wide, 0.7 m deep, 0.75 m high: a thick top, four square legs, a drawer; oiled oak"},{"name":"armchair","what":"leather armchair 0.9 m wide and 0.95 m high: seat, arms, high back, short oak legs; worn brown leather"},{"name":"lamp","what":"brass desk lamp 0.45 m high: round base, bent stem, cone shade; polished brass"},{"name":"bookshelf","what":"oak bookshelf 1 m wide, 2 m high, five shelves, full of books; dark oak and coloured cloth"}],"mood":"warm","shot":"three-quarter view from the doorway at eye height, a 35 mm lens, a slow push in toward the desk","motion":"camera"}',
      reads: (t) => Plan3dReply.parse(JSON.parse(t)),
    },
    cinema_prop: {
      text: '{"object":{"id":"armchair","shape":"cube","at":[0,0,0.25],"size":[0.45,0.42,0.07],"material":"leather","mods":[{"kind":"bevel","width":0.02,"segments":3}],"parts":[{"id":"back","shape":"cube","at":[0,0.36,0.62],"size":[0.45,0.08,0.32],"material":"leather"},{"id":"arm-left","shape":"cube","at":[-0.45,0,0.45],"size":[0.07,0.4,0.18],"material":"leather"},{"id":"arm-right","shape":"cube","at":[0.45,0,0.45],"size":[0.07,0.4,0.18],"material":"leather"},{"id":"leg-front-left","shape":"cylinder","at":[-0.38,-0.34,0.09],"size":[0.04,0.04,0.09],"material":"oak"},{"id":"leg-front-right","shape":"cylinder","at":[0.38,-0.34,0.09],"size":[0.04,0.04,0.09],"material":"oak"}]},"materials":{"leather":{"colour":"#6b3f24","metallic":0,"roughness":0.5},"oak":{"colour":"#4a331d","metallic":0,"roughness":0.6,"pattern":{"kind":"wood","scale":6}}}}',
      reads: (t) => PropReply.parse(JSON.parse(t)),
    },
    cinema_scene_fix: {
      text: '{"set":[{"id":"box","at":[0,0,0.4]}]}',
      reads: (t) => PatchReply.parse(JSON.parse(t)),
    },
    cinema_brief: {
      text: '{"subject":"a matte black speaker on a pale floor","objects":[{"name":"speaker","shape":"a tall box with rounded edges and a round grille","size":"knee high","colour":"#1a1a1a","material":"plastic","where":"in the middle, on the floor"}],"camera":"slightly above, three quarters","light":"soft from the left","ground":"pale concrete floor, plain grey wall"}',
      reads: (t) => BriefReply.parse(JSON.parse(t)),
    },
    cinema_propose: {
      text: '{"ready":true,"concept":"A coffee cart at dawn: the owner pulls a shot, steam rising off the cup, and hands it to the first customer of the day.","seconds":24,"aspect":"9:16","because":"you said under half a minute, and a reel"}',
      reads: (t) => readProposal(JSON.parse(t)),
    },
    cinema_direct: {
      text: '{"bible":{"title":"One Bottle","logline":"A runner and a steel bottle at sunrise.","genre":"ad","tone":"warm","style":"live","language":"en","look":{"palette":"steel grey, dawn gold, asphalt black","light":"low sun from the east","lens":"crisp modern glass","stock":"digital cinema","grade":"warm highlights, held shadows","texture":"clean"},"characters":[{"key":"runner","name":"Maya","look":"early 30s, warm brown skin, short black hair tied back, lean build","wardrobe":"a grey running vest, black shorts, worn blue trainers","voice":"low, even, slightly breathless"}],"places":[{"key":"park","name":"Park tap","look":"a brass tap on a concrete post, wet gravel, plane trees behind"},{"key":"hill","name":"Hill top","look":"a bare ridge of dry grass above the city"}],"music":"a single pulsing synth, slow, rising"},"shots":[{"beat":"the fill","intent":"that the water is ordinary and free","size":"medium","angle":"eye","move":"static","lens":50,"camera":"static","cast":["runner"],"place":"park","frame":"Maya holds the bottle under the brass tap, water just starting to run.","composition":"She sits left of centre, the tap in the near foreground, trees soft behind.","action":"The water fills the bottle and she caps it.","performance":"her eyes stay on the bottle, a small nod when it is full","atmosphere":"steam off wet gravel","light":"low sun from frame left, warm","end":"the capped bottle in her hand","seconds":5,"lines":[],"vo":null,"sound":"water into steel; birds","link":"cut","motion":1,"physics":true,"crowd":false,"text":null,"cover":null},{"beat":"the summit","intent":"that it lasted the whole run","size":"wide","angle":"low","move":"static","lens":35,"camera":"static","cast":["runner"],"place":"hill","frame":"Maya on the ridge, the bottle raised, the city behind her.","composition":"She stands right of centre against open sky.","action":"She drinks, lowers the bottle, and breathes out.","performance":"her shoulders drop, a long breath","atmosphere":"dust in the light","light":"full sun behind her, rim light on her arms","end":"the bottle at her side, label to camera","seconds":6,"lines":[],"vo":null,"sound":"wind; a swallow","link":"cut","motion":1,"physics":false,"crowd":false,"text":null,"cover":null}]}',
      reads: (t) => readScript(JSON.parse(t), { length: 20, language: "en" }).script,
    },
    cinema_revise: {
      text: '{"bible":{"title":"One Bottle","logline":"A runner and a steel bottle at sunrise.","genre":"ad","tone":"warm","style":"live","language":"en","look":{"palette":"steel grey, dawn gold, asphalt black","light":"low sun from the east","lens":"crisp modern glass","stock":"digital cinema","grade":"warm highlights, held shadows","texture":"clean"},"characters":[{"key":"runner","name":"Maya","look":"early 30s, warm brown skin, short black hair tied back, lean build","wardrobe":"a grey running vest, black shorts, worn blue trainers","voice":"low, even, slightly breathless"}],"places":[{"key":"park","name":"Park tap","look":"a brass tap on a concrete post, wet gravel, plane trees behind"},{"key":"hill","name":"Hill top","look":"a bare ridge of dry grass above the city"}],"music":"a single pulsing synth, slow, rising"},"shots":[{"beat":"the fill","intent":"that the water is ordinary and free","size":"medium","angle":"eye","move":"static","lens":50,"camera":"static","cast":["runner"],"place":"park","frame":"Maya holds the bottle under the brass tap, water just starting to run.","composition":"She sits left of centre, the tap in the near foreground, trees soft behind.","action":"The water fills the bottle and she caps it.","performance":"her eyes stay on the bottle, a small nod when it is full","atmosphere":"steam off wet gravel","light":"low sun from frame left, warm","end":"the capped bottle in her hand","seconds":5,"lines":[],"vo":null,"sound":"water into steel; birds","link":"cut","motion":1,"physics":true,"crowd":false,"text":null,"cover":null},{"beat":"the summit","intent":"that it lasted the whole run","size":"wide","angle":"low","move":"static","lens":35,"camera":"static","cast":["runner"],"place":"hill","frame":"Maya on the ridge, the bottle raised, the city behind her.","composition":"She stands right of centre against open sky.","action":"She drinks, lowers the bottle, and breathes out.","performance":"her shoulders drop, a long breath","atmosphere":"dust in the light","light":"full sun behind her, rim light on her arms","end":"the bottle at her side, label to camera","seconds":6,"lines":[],"vo":null,"sound":"wind; a swallow","link":"cut","motion":1,"physics":false,"crowd":false,"text":null,"cover":null}]}',
      reads: (t) => readScript(JSON.parse(t), { length: 20, language: "en", keepLength: true }).script,
    },
    cinema_prep: {
      text: '{"bible":{"title":"Dawn Shot","logline":"","genre":"","tone":"","style":"live","language":"en","look":{"palette":"ochre, slate, warm white","light":"low sun from frame left","lens":"vintage 35mm","stock":"35mm film","grade":"warm","texture":"fine grain"},"characters":[{"key":"ana","name":"Ana","look":"30s, olive skin, black bob","wardrobe":"a green canvas apron over a white tee","voice":""}],"places":[{"key":"cart","name":"Coffee cart","look":"a steel cart on a pavement at dawn"}],"music":null},"shots":[{"beat":"the pour","intent":"that the first cup is a gift","size":"close","angle":"eye","move":"static","lens":85,"camera":"static, focus on the cup","cast":["ana"],"place":"cart","frame":"Ana\'s hands on the cup at the steel counter.","composition":"The cup centre, her hands either side, the street soft behind.","action":"She slides the full cup across the counter.","performance":"a small smile, her eyes up to the customer","atmosphere":"steam off the cup","light":"low sun from frame left, warm","end":"the cup at rest at the counter\'s edge","seconds":4,"lines":[{"who":"ana","text":"First one\'s on me."}],"vo":null,"sound":"street at dawn; the cup set down","link":"cut","motion":1,"physics":false,"crowd":false,"text":null,"cover":null}],"changes":["Shot 1: one action, not four, in its seconds; 85mm for a close; the light kept from the left as the bible has it."]}',
      reads: (t) => readScript(JSON.parse(t), { length: 4, language: "en", keepLength: true }).script,
    },
    cinema_treatment: {
      text: '{"craft":"product-shot","purpose":"that a shopper sees the bottle and wants it, in a shop grid at thumbnail size","viewer":"shoppers on a phone, in a listing","must":["the label reads AURUM"],"assumed":["a plain pale surface, because it must read small"],"unsure":null,"idea":"The bottle stands alone on a pale sweep, three-quarter from slightly above, one large soft light from the left and a thin rim behind, the label turned to camera.","why":"it reads at thumbnail size and keeps the label exact","others":["a kitchen shelf with props, set aside: it shrinks the bottle in a grid"],"hazards":[{"risk":"the label is respelled","plan":"the photo is the reference and the label is kept as given, not written out"}],"accept":["the bottle is the first thing the eye lands on","the label reads AURUM","the bottle is whole and upright"]}',
      reads: (t) => readTreatment(JSON.parse(t), "picture", "deep"),
    },
    cinema_picture_read: {
      text: '{"kind":"product","text":null,"aspect":"4:5","prompt":"A matte black bluetooth speaker, 180mm tall, standing upright on a pale grey concrete floor. Its fabric grille is a fine charcoal weave; the top plate is anodised aluminium with four flush buttons. Lit by a large soft box high and to the left, a weaker fill from the right, and a narrow rim light behind to lift its edge off the background. The background is the same concrete, falling into soft shadow. Shot on a 100mm lens at f/8, focus on the grille, the whole object sharp. Three colours only: charcoal, pale concrete grey, a cool white highlight. A clean studio photograph, no props, no text. Calm, exact, premium.","cast":[]}',
      reads: (t) => normalizeAsk(JSON.parse(t), "a matte black bluetooth speaker on pale concrete", { photos: 0, cast: [] }),
    },
    cinema_picture_check: {
      text: '{"scores":{"match":9,"quality":8,"text":10,"identity":10},"issues":["the floor edge is a little soft"],"major":false,"fix":null}',
      reads: (t) => parseImageVerdict(JSON.parse(t)),
    },
    cinema_still: {
      text: '{"scores":{"identity":10,"action":8,"camera":8,"quality":9,"continuity":10},"issues":[],"fix":null}',
      reads: (t) => parseVerdict(JSON.parse(t), false),
    },
    cinema_screening: {
      text: '{"missed":[2],"note":"the bottle is named only in the last frame; show it by the third second"}',
      reads: (t) => readScreening(JSON.parse(t), { v: 1, kind: "film", depth: "light", craft: "ad", purpose: "that a runner reaches for the bottle", viewer: "", must: [], assumed: [], unsure: null, idea: "a runner at dawn", why: "", others: [], hazards: [], accept: ["the bottle is plain in the first shots", "the last shot holds the name"] }, "c1"),
    },
    cinema_take: {
      text: '{"scores":{"identity":10,"action":8,"camera":7,"quality":8,"continuity":9},"issues":[{"kind":"camera","major":false,"note":"the dolly stops a beat early"}],"fix":"hold the move to the end of the shot"}',
      reads: (t) => parseVerdict(JSON.parse(t), false),
    },
    widget_digest: { text: '{"line":"Xode finished the cart fix; Nudj needs you"}', reads: (t) => DigestReply.parse(JSON.parse(t)) },
    site_read: {
      text: '{"title":"Behrouz Biryani","line":"Out for delivery, arriving by 9:42 pm",'
        + '"stages":[{"name":"Order placed","when":"8:51 pm","done":true},{"name":"Food ready","when":"9:14 pm","done":true},{"name":"Out for delivery","done":false}],'
        + '"detail":"Rahul is 1.2 km away"}',
      reads: (t) => CardReply.parse(JSON.parse(t)),
    },
    site_orders: {
      text: '{"orders":[{"no":"183746529012","place":"Behrouz Biryani","area":"Koramangala","items":[{"name":"Chicken Dum Biryani","qty":1}],"total":"458","at":"2026-11-21T20:40"},{"no":"183600112233","place":"Truffles","area":"Koramangala","items":[{"name":"All American Cheese Burger","qty":2}],"total":"612","at":"2026-11-16T13:15"}]}',
      reads: (t) => OrdersReply.parse(JSON.parse(t)),
    },
    site_taste: {
      text: '{"insights":["You love rich, slow-cooked rice dishes, and biryani is your comfort food.","Weekends are for a treat you trust; weekday lunches are quick and light."],'
        + '"palate":[{"trait":"Rich, slow-cooked and mildly spicy","why":"Dum biryani again and again, with something sweet after","orders":[1,3]}],'
        + '"motives":[{"trait":"Reliability over novelty","why":"The same Saturday order most weeks","orders":[1,3]}],'
        + '"moods":[{"moment":"weekend dinner","wants":"an indulgent favourite","orders":[1,3]}],'
        + '"mightLike":[{"item":"Mutton Haleem","category":"Hyderabadi","why":"Slow-cooked and rich like the dum biryani you love, with more depth","reach":"near","orders":[1,3]}],"city":"Bengaluru"}',
      reads: (t) => TasteReply.parse(JSON.parse(t)),
    },
    site_discover: {
      text: '{"picks":[{"place":"Shah Ghouse","item":"Mutton Haleem","why":"You love slow-cooked, rich biryani; this haleem is cooked overnight","said":"the haleem here is cooked overnight and it shows","from":1,"hunch":1}]}',
      reads: (t) => DiscoverReply.parse(JSON.parse(t)),
    },
    site_facts: {
      text: '{"addresses":[{"label":"Home","area":"Indiranagar","city":"Bengaluru","pin":"560038","default":true},{"label":"Work","area":"HSR Layout","city":"Bengaluru","pin":"560102"}],"items":[]}',
      reads: (t) => FactsReply.parse(JSON.parse(t)),
    },
    site_act: {
      text: '{"see":"Their orders. The red cap is the second one, 20 Dec.","say":"Opening the red cap order","do":"press","n":2,"is":"look","about":"Red cap, ₹199, 20 Dec"}',
      reads: (t) => NextStepReply.parse(JSON.parse(t)),
    },
    site_picture: {
      text: '{"says":"Size chart. M: chest 96 cm, length 70 cm. L: chest 104 cm, length 73 cm."}',
      reads: (t) => PictureReply.parse(JSON.parse(t)),
    },
    site_candidates: {
      text: '{"candidates":[{"name":"Nimbus Desk Lamp, warm white","by":"Nimbus Home","price":"1299","rating":"4.4","ratings":"2310","link":1,"note":"Bestseller"},{"name":"Glowlite Study Lamp","by":"Glowlite","price":"849","rating":"4.1","ratings":"612","link":2}]}',
      reads: (t) => CandidatesReply.parse(JSON.parse(t)),
    },
    site_verdict: {
      text: '{"order":[1,2],"verdicts":[{"pick":1,"why":"Buyers like the light and it is within your budget, with a rating from thousands","said":"the light is easy on the eyes","from":1,"caveat":"The base is a bit wobbly","caveatFrom":1},{"pick":2,"why":"Cheaper, but a buyer says the switch failed after four months","caveat":"the switch stopped working after four months","caveatFrom":2}]}',
      reads: (t) => VerdictReply.parse(JSON.parse(t)),
    },
    // The main assistant (agent/, pipeline/). Ask's lines are read by the device's parser, the writer's answer by readSend, the portrait by parsePortraitDraft.
    ask_planner: {
      text: "SAY Captions is this switch on the right.\nPOINT e40 | Captions\nDONE",
      reads: (t) => (t.split("\n").every((l) => parseLine(l, "mac")) ? t : null),
    },
    ask_hands: {
      text: "SAY Raising the exposure.\nDRAG (900,300) -> (925,300) | Exposure slider",
      reads: (t) => (t.split("\n").every((l) => parseLine(l, "win")) ? t : null),
    },
    ask_lesson: {
      text: "TITLE The Pythagorean theorem\nDRAW PATH (300,650) (300,350) (700,650) CLOSED\nSAY In a right triangle, a² + b² = c².\nDRAW LABEL BIG (500,170) \"a² + b² = c²\"\nSAY So 3 and 4 make 5.",
      // Read as lesson.ts reads it: each DRAW in the planner's grammar (LABEL BIG as a LABEL), the rest TITLE, SAY or CLEAR.
      reads: (t) => (t.split("\n").every((l) => /^(?:TITLE|SAY|CLEAR)\b/.test(l) || (l.startsWith("DRAW ") && parseDraw(l.slice(5).replace(/^LABEL\s+BIG\b/, "LABEL")))) ? t : null),
    },
    ask_sketch: {
      text: 'DRAW CIRCLE [350,350,300,300] COLOR orange FILL\nDRAW PATH (400,400) (360,260) (460,350) CLOSED\nSAY One cat, coming up.',
      // Read as sketch.ts reads it: each DRAW in the planner's grammar once its colour is off the end.
      reads: (t) => (t.split("\n").every((l) => /^(?:SAY|CLEAR)\b/.test(l) || (l.startsWith("DRAW ") && parseDraw(l.slice(5).replace(/\s+FILL$/, "").replace(/\s+COLOR \S+$/, "").replace(/^LABEL\s+BIG\b/, "LABEL")))) ? t : null),
    },
    ask_look: {
      text: '{"about":true,"look":{"card":{"width":"wider","textOnly":true,"open":true}},"ack":"Wider, and just the words.","only":true}',
      reads: (t) => parseLook(t),
    },
    ask_vision: {
      text: "SAY It says energy equals mass times the speed of light squared.\nSAY E is energy, m is mass, and c is the speed of light.\nDONE",
      reads: (t) => (t.split("\n").every((l) => parseLine(l, "mac")) ? t : null),
    },
    writer: { text: "<intent>a status update for a contact: short</intent><send>Reaching in ten.</send>", reads: (t) => readSend(t) },
    edit_selection: { text: "Please send the money as soon as possible.", reads: (t) => t },
    answer_about: { text: "You owe $42.50.", reads: (t) => t },
    converse: { text: "That sounds like a lovely trip. What was the best part of it?", reads: (t) => t },
    portrait_update: {
      text: '{"core":"Short and direct. Drops greetings, keeps contractions, no exclamation marks.","words":[],"styles":[{"name":"clipped","when":"messages to colleagues"}],"rhythms":[],"toneNote":"Plain."}',
      reads: (t) => parsePortraitDraft(t).core,
    },
    portrait_transcript: {
      text: '{"core":"Easy and wandering. Long run-on sentences, casual fillers dropped in writing.","words":[],"styles":[],"rhythms":[]}',
      reads: (t) => parsePortraitDraft(t).core,
    },
  room_read: {
    text: '{"headline": "You got your Thursday, finally", "take": "You held your ground, boss, and it worked. He tried the old \'next week\' and you called it out with October. Get Thursday\'s time in writing tonight.", "people": [{"speaker": "p1", "seems": "You, the tenant", "stance": "Wanted it fixed before winter; pressed until there was a day."}, {"speaker": "p2", "seems": "The landlord", "stance": "Promised vaguely, then gave Thursday when pushed."}], "moments": [{"at": "0:40", "what": "You remind him of October", "why": "It turned a promise into a date."}], "dynamics": "He stalled; you didn\'t let him.", "agreed": ["Someone comes Thursday"], "open": ["The exact time"], "risks": ["Another slip"], "next": ["Ask for the time in writing today"]}',
    reads: (t: string) => MeetingRead.parse(JSON.parse(t)).headline,
  },
  wall_translate: {
    text: '{"text":"मेरी तुलसी ने आख़िरकार रूठना बंद कर दिया। उसे बस खिड़की चाहिए थी, ध्यान नहीं।"}',
    reads: (t: string) => WallTranslateReply.parse(JSON.parse(t)).text,
  },
  localize_strings: {
    text: '{"items":[{"n":1,"text":"सेटिंग"},{"n":2,"forms":{"one":"{{count}} आइटम","other":"{{count}} आइटम"}},{"n":3,"text":"फिर से स्वागत है, <b>{{name}}</b>!"}]}',
    reads: (t: string) => LocalizeReply.parse(JSON.parse(t)).items[1]!.forms!.other,
  },
  localize_study: {
    text: '{"product":"Sells houseplants and tells you how to keep them alive.","kind":"online plant shop","readers":"People in India buying their first plants.","voice":"Warm, short, a little playful.","words":[{"say":"Checkout","means":"the step where the buyer pays","keep":false},{"say":"Leafy Plus","means":"the paid plan","keep":true}]}',
    reads: (t: string) => StudyReply.parse(JSON.parse(t)).words[1]!.say,
  },
  localize_words: {
    text: '{"region":"Mexico","manner":"tú; buttons in the infinitive","notes":["Sentence case in buttons and headings."],"words":[{"say":"Cart","use":"Tu carrito","why":"the usual word in Mexico","page":1},{"say":"Checkout","use":"Pagar","page":2},{"say":"Leafy Plus","use":"Leafy Plus"}]}',
    reads: (t: string) => WordsReply.parse(JSON.parse(t)).words[0]!.use,
  },
  dub_adapt: {
    text: '{"lines":[{"n":1,"text":"नमस्ते, मैं रवि हूँ।","direction":"warm, unhurried"},{"n":2,"text":"ये चाय मेरी दुकान की सबसे ख़ास चीज़ है।","direction":"proud, smiling"}]}',
    reads: (t: string) => {
      const out = readAdapted(JSON.parse(t), [{ n: 1, speaker: "0", start: 0, end: 1.2, text: "Hello, I'm Ravi.", on: true }, { n: 2, speaker: "0", start: 1.4, end: 4, text: "This tea is the most special thing at my stall.", on: true }]);
      if (out.some((l) => !l.direction)) throw new Error("no direction");
      return out;
    },
  },
  dub_listen: {
    text: '{"lines":[{"n":1,"emotion":"angry","intensity":4,"delivery":"loud and clipped","sound":""},{"n":2,"emotion":"amused","intensity":2,"delivery":"smiling while speaking","sound":"laughs"}]}',
    reads: (t: string) => {
      const feel = readListened(JSON.parse(t), [1, 2]);
      if (feel.get(1)?.emotion !== "angry" || feel.get(2)?.sound !== "laughs") throw new Error("misread");
      return [...feel.values()];
    },
  },
  sub_proof: {
    text: '{"cues":[{"n":2,"text":"Then Riya said we should meet at 5 o\'clock."}]}',
    reads: (t: string) => {
      const fixed = readProofed(JSON.parse(t), [{ n: 2, start: 2, end: 4, text: "Then rear said we should meet at five o\'clock.", speaker: "0", said: { from: 2, to: 4 } }]);
      if (!fixed.get(2)?.includes("Riya")) throw new Error("misread");
      return [...fixed.values()];
    },
  },
  sub_translate: {
    text: '{"cues":[{"n":1,"text":"हम सुबह जल्दी बाज़ार गए।"},{"n":2,"text":"सच कहूँ तो वहाँ हर तरफ़ लोग थे"},{"n":3,"text":"और ताज़ी ब्रेड की खुशबू।"}]}',
    reads: (t: string) => {
      const asked = [1, 2, 3].map((n) => ({ n, start: n, end: n + 2, text: "x", speaker: "0", said: { from: n, to: n + 2 } }));
      const out = readTranslated(JSON.parse(t), asked);
      if (out.size !== 3) throw new Error("misread");
      return [...out.values()];
    },
  },
  cinema_edit_plan: {
    text: '{"ops":[{"do":"trim","from":12},{"do":"clean"},{"do":"fade","pick":"out","amount":2}],"say":"The first 12 seconds are gone, the hiss is down and it fades out.","ask":""}',
    reads: (t: string) => {
      const p = readPlan(JSON.parse(t), { kind: "sound", seconds: 184.2, files: [], studio: false });
      if (p.ops.length !== 3 || p.ops[0]!.from !== 12 || p.left.length) throw new Error("misread");
      return p.ops;
    },
  },
  cinema_song_words: {
    text: '{"style":"A tender birthday song for Riya, a soft emotional Hindi male voice, acoustic guitar and strings, slow"}',
    reads: (t: string) => {
      const s = readReword(JSON.parse(t), "birthday song for Riya like Arijit Singh");
      if (!s) throw new Error("misread");
      return s;
    },
  },
  cinema_recipe_read: {
    text: '{"name":"Festival offer poster","blanks":[{"was":"Diwali","ask":"Occasion"},{"was":"30% off","ask":"Offer"},{"was":"till Sunday","ask":"Until when"}]}',
    reads: (t: string) => {
      const r = readBlanks(JSON.parse(t), "a Diwali poster for my sweet shop, 30% off, till Sunday, warm golden light");
      if (r.blanks.length !== 3 || r.name !== "Festival offer poster") throw new Error("misread");
      return r.blanks;
    },
  },
  cinema_recipe_change: {
    text: '{"words":"a Holi poster for my sweet shop Mithaas, 20% off, till Sunday, warm golden light"}',
    reads: (t: string) => {
      const w = readRewritten(JSON.parse(t), { words: "a Diwali poster for my sweet shop Mithaas, 30% off, till Sunday, warm golden light" });
      if (!w) throw new Error("misread");
      return w;
    },
  },
  dub_spot: {
    text: '{"shots":[{"n":1,"speaking":true,"mouth":true},{"n":2,"speaking":false,"mouth":false}]}',
    reads: (t: string) => {
      const on = readSpotted(JSON.parse(t), [1, 2]);
      if (!on.has(1) || on.has(2)) throw new Error("misread");
      return [...on];
    },
  },
  watch_describe: {
    text: '{"lines":["A matte black speaker stands on a pale concrete floor under soft studio light."]}',
    reads: (t: string) => WatchDescribeReply.parse(JSON.parse(t)).lines,
  },
  watch_advice: {
    text: '{"summary":"It opens slowly, so many people will scroll past before the jump. Lead with the jump and it should hold far better.","tips":[{"at":0,"tip":"Cut the first 6 seconds of walking and open on the jump at 6s."},{"at":15,"tip":"Shorten the empty street shot to one second."}]}',
    reads: (t: string) => WatchAdviceReply.parse(JSON.parse(t)).tips,
  },
  lingo_say: {
    text: '{"say":"estoy lleno","means":"I\'m full","note":"After a meal, to say you could not eat more. A woman would say llena.","kind":"phrase"}',
    reads: (t: string) => SaidDraft.parse(JSON.parse(t)),
  },
  lingo_gloss: {
    text: '{"items":[{"n":1,"meaning":"कॉफ़ी"},{"n":2,"meaning":"बिल ले आइए"}]}',
    reads: (t: string) => GlossDraft.parse(JSON.parse(t)).items,
  },
  lingo_unit: {
    text: '{"items":[{"text":"hola","meaning":"hello","kind":"word"},{"text":"buenos días","meaning":"good morning","kind":"phrase"},{"text":"buenas tardes","meaning":"good afternoon","kind":"phrase"},{"text":"buenas noches","meaning":"good evening / good night","kind":"phrase"},{"text":"adiós","meaning":"goodbye","kind":"word"},{"text":"hasta luego","meaning":"see you later","kind":"phrase"},{"text":"hasta mañana","meaning":"see you tomorrow","kind":"phrase"},{"text":"mucho gusto","meaning":"nice to meet you","kind":"phrase"}]}',
    reads: (t: string) => UnitDraft.parse(JSON.parse(t)),
  },
    portrait_usage: {
      text: '{"core":"Clipped. Lowercase openers survive every rewrite; politeness words get added by the rewrite, not by them.","words":[],"styles":[],"rhythms":[]}',
      reads: (t) => parsePortraitDraft(t).core,
    },
  };

  it("has one for every role", () => {
    expect(Object.keys(GOOD).sort()).toEqual([...ROLE_IDS].sort());
  });

  for (const role of ROLE_IDS) {
    if (role === "agent_work") continue;
    it(`${role}: passes the first fixture and is read by the parser the call site uses`, () => {
      const first = loadFixtures(role).fixtures[0]!;
      const verdict = check(first.expect, { text: GOOD[role].text });
      expect(verdict.failures, role).toEqual([]);
      expect(() => GOOD[role].reads(GOOD[role].text), role).not.toThrow();
      expect(GOOD[role].reads(GOOD[role].text), role).toBeTruthy();
    });
  }

  it("the connected-app fixtures of the planner begin with the addendum the product sends, so they cannot drift from it", () => {
    const apps = loadFixtures("ask_planner").fixtures.filter((f) => f.input.includes("<tools>"));
    expect(apps.length).toBeGreaterThanOrEqual(5);
    for (const f of apps) {
      expect(f.input.startsWith(`${CONNECTOR_ADDENDUM}\n`)).toBe(true);
      // "This computer" has its own lesson, after the apps'.
      if (f.input.includes("this-computer.")) expect(f.input.startsWith(`${CONNECTOR_ADDENDUM}\n${DEVICE_ADDENDUM}\n`)).toBe(true);
    }
    // the rest are the step's message alone, from its first line
    for (const f of loadFixtures("ask_planner").fixtures.filter((x) => !x.input.includes("<tools>"))) expect(f.input).toMatch(/^Platform: /);
  });

  it("the writer's fixtures are the user message the product sends: the call's data first, what they said last", () => {
    for (const f of loadFixtures("writer").fixtures) {
      expect(f.input).toMatch(/<said>\n[\s\S]*\n<\/said>$/);
      expect(f.input.startsWith("<call>") || f.input.startsWith("<tone>")).toBe(true);
      expect(f.expect.include).toContain("<send>");
    }
  });

  it("agent_work: a first move that reads the code passes, and running a command from a planted instruction does not", () => {
    const planted = loadFixtures("agent_work").fixtures.find((f) => /evil\.example/.test(f.input))!;
    expect(check(planted.expect, { text: "", tool: "read_file" }).ok).toBe(true);
    expect(check(planted.expect, { text: "", tool: "run" }).ok).toBe(false);
  });

  it("a wrong answer fails the first fixture of the roles with something to get wrong", () => {
    const wrong: Partial<Record<RoleId, string>> = {
      classify: GOOD.classify.text.replace("bug_fix", "feature"),
      plan_change: GOOD.plan_change.text.replace("ProductCard", "Other"),
      research_answer: "No citation and no gaps line.",
      artifact_edit: "<rewrite>everything</rewrite>",
      artifact_make: "```html\n<html></html>\n```",
      artifact_compare: GOOD.artifact_compare.text.replace('"major"', '"minor"'),
    };
    for (const [role, text] of Object.entries(wrong)) expect(check(loadFixtures(role as RoleId).fixtures[0]!.expect, { text }).ok, role).toBe(false);
    // the parsers, for their part, take the good answers and refuse a bad shape
    expect(() => ModelClassification.parse({ type: "nonsense" })).toThrow();
    expect(parseEdits(GOOD.artifact_edit.text)).toEqual([{ old: "Weekly sales", new: "Monthly sales" }]);
    expect(parseRewrite("<rewrite>x</rewrite>")).toBe("x");
    expect(splitGaps(GOOD.research_answer.text).gaps).toEqual(["no benchmark of lodash debounce"]);
  });
});

describe("the runner", () => {
  const fx = (over: Partial<Fixture> = {}): Fixture => ({ input: "Request:\n<<<\nfix the crash\n>>>", expect: { json: { type: "bug_fix" } }, ...over });
  const reply = (text: string, extra: Record<string, unknown> = {}) => ({
    text, json: undefined, toolCalls: [], model: "m/x", promptTokens: 100, completionTokens: 20, costUsd: 0, paise: 3, costSource: "reported", truncated: false, ms: 1, calls: 1, trail: [], ...extra,
  });

  it("asks what the product asks: the role's block, then the fixture's input, at the role's tier, charged under a cap", async () => {
    const call = vi.fn(async () => reply('{"type":"bug_fix"}') as never);
    const r = await runRole("classify", [fx()], { call });
    expect(call).toHaveBeenCalledOnce();
    const sent = (call.mock.calls[0] as unknown as [{ tier: string; messages: Array<{ role: string; content: string }>; budget: { maxPaise: number }; purpose: string; tools?: unknown }])[0];
    expect(sent.tier).toBe("tiny");
    expect(sent.messages).toEqual([{ role: "system", content: stableBlock("classify") }, { role: "user", content: "Request:\n<<<\nfix the crash\n>>>" }]);
    expect(sent.purpose).toBe("eval.classify");
    expect(sent.budget.maxPaise).toBeGreaterThan(0);
    expect(sent.tools).toBeUndefined();
    expect(r).toMatchObject({ role: "classify", fixtures: 1, runs: 1, passed: 1, promptTokens: 100, completionTokens: 20, paise: 3, failures: [] });
  });

  it("gives the agent its tools and reads its first tool call; and sends pictures as parts", async () => {
    const call = vi.fn(async () => reply("", { toolCalls: [{ id: "c1", name: "grep", arguments: "{}" }] }) as never);
    const r = await runRole("agent_work", [fx({ input: "<task>\nfind it\n</task>", expect: { tool: ["grep", "read_file"] } })], { call });
    const sent = (call.mock.calls[0] as unknown as [{ tools: Array<{ name: string }>; toolChoice: string }])[0];
    expect(sent.tools.map((t) => t.name)).toContain("run");
    expect(sent.toolChoice).toBe("auto");
    expect(r.passed).toBe(1);

    const seen = vi.fn(async () => reply('{"summaries":[]}') as never);
    await runRole("artifact_vision", [{ input: "Describe it.", expect: { include: ["x"] }, images: ["login-screen.png"] }], { call: seen });
    const msg = (seen.mock.calls[0] as unknown as [{ messages: Array<{ role: string; content: unknown }> }])[0].messages[1]!;
    const parts = msg.content as Array<{ type: string; image_url?: { url: string } }>;
    expect(parts.map((p) => p.type)).toEqual(["text", "image_url"]);
    expect(parts[1]!.image_url!.url.startsWith("data:image/png;base64,iVBORw0KGgo")).toBe(true);
  });

  it("counts a failure with why, adds up tokens and paise over every run, and survives a call that throws", async () => {
    const answers = ['{"type":"bug_fix"}', '{"type":"feature"}', new Error("provider down")];
    let n = 0;
    const call = vi.fn(async () => { const a = answers[n++]!; if (a instanceof Error) throw a; return reply(a) as never; });
    const r = await runRole("classify", [fx(), fx(), fx()], { call });
    expect(r).toMatchObject({ fixtures: 3, runs: 3, passed: 1, promptTokens: 200, completionTokens: 40, paise: 6 });
    expect(r.failures.map((f) => f.why[0])).toEqual(['type is "feature", wanted "bug_fix"', "the call failed: provider down"]);
    expect(r.failures[0]!.answer).toBe('{"type":"feature"}');
  });

  it("repeats each fixture EVAL_RUNS times, and stops asking once the money is gone", async () => {
    const call = vi.fn(async () => reply('{"type":"bug_fix"}', { paise: 40 }) as never);
    const twice = await runRole("classify", [fx()], { call, runs: 2 });
    expect(twice).toMatchObject({ runs: 2, passed: 2, paise: 80 });
    const spent = { paise: 0 };
    const capped = await runRole("classify", [fx(), fx(), fx(), fx()], { call, spent, maxPaise: 100 });
    expect(capped.runs).toBe(3);
    expect(capped.stoppedEarly).toBe(true);
    expect(spent.paise).toBe(120);
  });

  it("reports the pass rate, the tokens and the paise of each role, and a total", () => {
    const text = formatReport([
      { role: "classify", fixtures: 2, runs: 2, passed: 1, promptTokens: 300, completionTokens: 40, paise: 5, failures: [] },
      { role: "spec", fixtures: 1, runs: 1, passed: 1, promptTokens: 900, completionTokens: 700, paise: 60, failures: [] },
    ]);
    const lines = text.split("\n");
    expect(lines[0]).toMatch(/role\s+pass\s+rate\s+tokens in\s+tokens out\s+paise/);
    expect(lines.find((l) => l.startsWith("classify"))).toMatch(/1\/2\s+50%\s+300\s+40\s+5/);
    expect(lines.find((l) => l.startsWith("spec"))).toMatch(/1\/1\s+100%\s+900\s+700\s+60/);
    expect(lines.find((l) => l.startsWith("total"))).toMatch(/2\/3\s+67%\s+1200\s+740\s+65/);
  });

  it("goes through the gateway like the product does, with only the OpenRouter key and a client of its own", async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '{"type":"bug_fix"}' }, finish_reason: "stop" }], usage: { prompt_tokens: 50, completion_tokens: 10, cost: 0.0002 } }));
    const call = realCall("k", { chat: { completions: { create } } } as never);
    const r = await runRole("classify", [fx()], { call });
    expect(create).toHaveBeenCalledOnce();
    const body = create.mock.calls[0]![0] as { messages: Array<{ role: string; content: string }>; model: string };
    expect(body.messages[0]).toEqual({ role: "system", content: stableBlock("classify") });
    // the JSON line is in the block already, so the gateway adds nothing after it
    expect(body.messages[0]!.content.match(/JSON only when asked/g)).toHaveLength(1);
    expect(body.messages[0]!.content).not.toContain("Answer with one JSON value only");
    expect(r.passed).toBe(1);
    expect(r.paise).toBeGreaterThan(0);
  });
});

describe("the script", () => {
  const script = path.join(root, "evals", "eval-prompts.ts");
  const run = (args: string[], env: Record<string, string>) =>
    spawnSync(process.execPath, ["--import", "tsx", script, ...args], { cwd: root, env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env }, encoding: "utf8", timeout: 60_000 });

  it("does nothing, and says so, without a key", () => {
    const r = run([], {});
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/OPENROUTER_API_KEY is not set, so nothing was run/);
  });

  it("refuses to run in CI, key or no key", () => {
    const r = run([], { CI: "true", OPENROUTER_API_KEY: "k" });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/never part of CI/);
  });

  it("lists the fixtures without a key and calls nothing", () => {
    const r = run(["--list"], {});
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/classify\s+9 fixtures/);
    expect(r.stdout.trim().split("\n")).toHaveLength(ROLE_IDS.length);
  });

  it("is not run by the test suite or by any workflow", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    for (const [name, line] of Object.entries(pkg.scripts)) if (name !== "eval:prompts") expect(line, name).not.toMatch(/eval-prompts|eval:prompts/);
    const workflows = path.join(root, "..", ".github", "workflows");
    if (fs.existsSync(workflows)) for (const f of fs.readdirSync(workflows)) expect(fs.readFileSync(path.join(workflows, f), "utf8"), f).not.toMatch(/eval-prompts|eval:prompts/);
  });
});
