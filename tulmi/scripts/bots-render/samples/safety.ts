/**
 * A SAFETY CHECK for the render check and for tests/code-safety-{view,screens}.test.ts: one shop, in every state its page has. The pages are made by the
 * real code (code/safety/view.ts) from runs and findings written here, so the words on them are the ones a person gets.
 */
import { titleOf } from "../../../src/code/safety/classes.js";
import type { ClassId, SafetyFinding, SafetyRun } from "../../../src/code/safety/types.js";
import { estimateWords, findingOf, pageOf, type CoveragePage, type FindingPage, type Readout, type SafetyPage } from "../../../src/code/safety/view.js";
import { FIXED_NOW } from "../../../src/experience/bots/fixtures.js";

export const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
export const RUN_ID = "22222222-2222-4222-8222-222222222222";
const DAY = 86_400_000;
const SHA = "c".repeat(40);

export const safetyRun = (o: Partial<SafetyRun> = {}): SafetyRun => ({
  id: RUN_ID, userId: "u", projectId: PROJECT_ID, auditJobId: "33333333-3333-4333-8333-333333333333", fixJobId: null, status: "ready", stage: "settle", partial: false, version: 3,
  branch: "main", sha: SHA, isPublic: false, rulesV: 1, cursor: {}, threat: null, whole: {}, counts: null, gaps: [],
  estimate: { files: 418, chars: 1_400_000, calls: 90, minutes: 21, paise: 12_000 }, fixBranch: "", fixRound: 0, reason: "",
  createdAt: FIXED_NOW - 40 * 60_000, updatedAt: FIXED_NOW - 60_000, endedAt: FIXED_NOW - 60_000, ...o,
});

export const safetyFinding = (no: number, cls: ClassId, path: string, line: number, o: Partial<SafetyFinding> = {}): SafetyFinding => ({
  runId: RUN_ID, no, fp: `fingerprint-${no}`, cls, severity: "soon", confidence: "confirmed", reach: "signed_in", gain: "others_data", path, line, lineTo: line, blobSha: "b".repeat(40), spanHash: "",
  title: titleOf(cls, path), how: "Anyone who is signed in can change the number at the end of the address and is shown somebody else's order.",
  impact: "Names, addresses and what was bought, for every order in the shop.", evidence: "The order is looked up by its number alone. Nothing compares its owner with who is asking.",
  fix: "Look the order up by its number and by who is signed in, and answer that there is no such order when they don't match.", must: "An order is only ever read by its owner.",
  trail: [{ path: "src/routes/orders.ts", line: 18, note: "The number comes in with the address." }, { path, line, note: "The order is read with nothing but that number." }],
  touches: [path], by: "model", finder: "a-model", judge: "b-model", who: "xode", steps: [], also: [], status: "open", why: "", closure: null, ...o,
});

const F = safetyFinding;
const KEY_STEPS = ["Make a new key in Stripe, under Developers, API keys.", "Put it in your host's settings as STRIPE_KEY.", "Check a payment goes through, then roll the old key so it stops working."];
export const FINDINGS: SafetyFinding[] = [
  F(1, "auth.object", "src/orders/read.ts", 41, { severity: "now" }),
  F(2, "in.sql", "src/search/products.ts", 77, { severity: "now", reach: "anyone", gain: "everything", also: ["src/search/brands.ts:31", "src/search/tags.ts:29"] }),
  F(3, "auth.missing", "src/admin/refunds.ts", 12, { confidence: "likely", judge: undefined, evidence: "whether your host checks who is asking before this route" }),
  F(4, "in.ssrf", "src/images/import.ts", 55),
  F(5, "dep.known", "package-lock.json", 0, { by: "rule", judge: undefined, evidence: "The version in your list has a known hole." }),
  F(6, "limit.abuse", "src/auth/signIn.ts", 20, { severity: "worth" }),
  F(7, "web.headers", "src/server/index.ts", 9, { severity: "know", by: "rule" }),
  F(8, "secret.code", "src/pay.ts", 3, { severity: "now", who: "person", by: "rule", steps: KEY_STEPS, fix: "", evidence: "It has the shape of a live key." }),
  F(9, "secret.history", "config/old.json", 14, { who: "person", by: "rule", steps: KEY_STEPS, fix: "" }),
  F(10, "in.xss", "src/pages/product.tsx", 88, { severity: "now", status: "refuted", why: "this line stops it, src/pages/clean.ts:20" }),
  F(11, "auth.csrf", "src/routes/profile.ts", 33, { status: "dismissed", why: "only our own app calls this" }),
];

export const READOUT: Readout = {
  read: { files: 418, read: 310, rulesOnly: 91, unread: 17, notReached: 0, closely: 96, once: 214 },
  gaps: [
    { code: "too_big", what: "src/legacy/pay.php", n: 1 }, { code: "too_big", what: "src/legacy/reports.php", n: 1 }, { code: "secret_unmasked", what: "src/a.js", n: 1 },
    { code: "binary", what: "", n: 14 }, { code: "unsure", what: "src/orders/export.ts: Someone else's data", n: 1 }, { code: "history_old", what: "", n: 0 },
    { code: "always_live", what: "", n: 0 }, { code: "always_settings", what: "", n: 0 }, { code: "always_branches", what: "", n: 0 },
  ],
  classes: {}, rest: false,
};
const ALWAYS = READOUT.gaps.slice(-3);

const project = { id: PROJECT_ID, name: "shop-api", branch: "main", isPublic: false };
const estimate = estimateWords({ files: 418, chars: 1_400_000, calls: 90, minutes: 21, paise: 12_000 }, { plan: null, mayPaise: 60_000 });
const page = (o: Partial<Parameters<typeof pageOf>[0]>): SafetyPage => pageOf({ project, run: safetyRun(), findings: FINDINGS, readout: READOUT, ...o });
const CLOSED = { state: "closed", how: "model", sha: SHA, why: "", at: FIXED_NOW } as const;
const after = (f: SafetyFinding): SafetyFinding => (f.no > 4 ? f : f.no === 3 ? { ...f, status: "still_open", why: "the check it needs is in your host's settings" } : { ...f, status: "closed", closure: CLOSED });
const FIXED = { fixJobId: "44444444-4444-4444-8444-444444444444", fixBranch: "tailzu/project-upkeep-1a2b", version: 6 };
const PR = "https://github.com/acme/shop-api/pull/12";

/** 300 findings: the most a check keeps. */
export const MANY: SafetyFinding[] = Array.from({ length: 300 }, (_, i) => {
  const cls = (["auth.object", "in.sql", "in.xss", "limit.abuse"] as const)[i % 4]!;
  return F(i + 1, cls, `src/area-${i % 40}/a-rather-long-file-name-${i}.ts`, i + 3, { severity: i < 60 ? "now" : i < 160 ? "soon" : i < 240 ? "worth" : "know", ...(i % 9 === 8 ? { who: "person" as const } : {}) });
});

export const SAFETY_PAGES = {
  new: page({ run: null, findings: [], readout: null, estimate: { ...estimate, share: "about a quarter of this month's usage" } }),
  again: page({
    run: null, findings: [], readout: null, estimate: { ...estimate, share: "most of this month's usage", covers: "This will cover about 60% of the project. The most exposed files go first." },
    older: { run: RUN_ID, when: FIXED_NOW - 21 * DAY, open: 4 },
  }),
  empty: page({ run: null, findings: [], readout: null, readable: false }),
  working: page({ run: safetyRun({ status: "auditing", stage: "hunt", endedAt: null }), readout: { ...READOUT, read: { ...READOUT.read, notReached: 187 } } }),
  many: page({}),
  none: page({ findings: [], readout: { ...READOUT, read: { files: 212, read: 180, rulesOnly: 32, unread: 0, notReached: 0, closely: 70, once: 110 }, gaps: ALWAYS } }),
  partial: page({
    run: safetyRun({ partial: true }), findings: FINDINGS.slice(0, 4),
    readout: { ...READOUT, rest: true, read: { files: 418, read: 231, rulesOnly: 40, unread: 3, notReached: 144, closely: 96, once: 135 }, gaps: [{ code: "not_reached", what: "", n: 144 }, ...READOUT.gaps] },
  }),
  stopped: page({
    run: safetyRun({ status: "stopped", stage: "hunt", reason: "You stopped this job." }), findings: FINDINGS.slice(0, 2),
    readout: { ...READOUT, rest: true, read: { files: 418, read: 88, rulesOnly: 91, unread: 3, notReached: 236, closely: 60, once: 28 } },
  }),
  fixing: page({ run: safetyRun({ status: "fixing", ...FIXED, endedAt: null }), findings: FINDINGS.map((f) => (f.no <= 4 ? { ...f, status: "fixing" } : f)) }),
  checked: page({ run: safetyRun({ status: "checked", ...FIXED }), findings: FINDINGS.map(after), prUrl: PR }),
  merged: page({ run: safetyRun({ status: "checked", ...FIXED }), findings: FINDINGS.map(after).map((f) => (f.no === 1 ? { ...f, closure: { ...CLOSED, sha: "old" } } : f)), prUrl: PR, merged: (f) => (f.closure?.sha === SHA ? "merged" : "merged_changed") }),
  public: page({ project: { ...project, isPublic: true }, run: safetyRun({ isPublic: true }) }),
  huge: page({ findings: MANY, readout: { ...READOUT, gaps: [...Array.from({ length: 900 }, (_, i) => ({ code: "too_big" as const, what: `src/legacy/area-${i % 30}/a-long-file-name-${i}.php`, n: 1 })), ...ALWAYS] } }),
} satisfies Record<string, SafetyPage>;

const LINES = [
  "export async function readOrder(req: Request) {", "  const id = Number(req.params.id);", "  if (!Number.isInteger(id)) throw new BadRequest();",
  "  const order = await db.orders.findUnique({ where: { id }, include: { address: true, lines: true } });", "  if (!order) throw new NotFound();", "  return order;", "}",
].map((text, i) => ({ n: 38 + i, text, hit: i === 3 }));
export const SAFETY_ONE = {
  fix: findingOf(safetyRun(), FINDINGS[0]!, { lines: LINES, why: "" }),
  likely: findingOf(safetyRun(), { ...FINDINGS[2]!, also: ["src/admin/users.ts:40"] }, { lines: null, why: "This file is not there any more." }),
  yours: findingOf(safetyRun(), FINDINGS[7]!, { lines: null, why: "I don't show these lines: they hold a key." }),
  aside: findingOf(safetyRun(), FINDINGS[10]!, { lines: LINES, why: "" }),
} satisfies Record<string, FindingPage>;

const outcome = (i: number): string => (i % 9 === 4 ? 'Read once. I could not tell about "Someone else\'s data".' : i % 5 === 0 ? "Checked by rules, not read." : i % 3 ? "Read once." : "Read closely.");
export const SAFETY_COVER: CoveragePage = {
  summary: [SAFETY_PAGES.many.coverage],
  classes: ["Someone else's data", "Pages that never ask who is there", "Commands made from what people send", "Keys in the code", "Known holes in packages"].map((name, i) => ({
    name, how: i > 2 ? "By rules" : "By rules and by reading", outcome: i === 1 ? "Looked for in 310 files. Not settled in 3 files." : "Looked for in 310 files.",
  })),
  files: Array.from({ length: 100 }, (_, i) => ({ path: `src/area-${i % 12}/file-${i}.ts`, outcome: outcome(i) })), page: 1, pages: 5,
};

const at = (p: SafetyPage | null, q = ""): string => `GET /v1/bots/code/projects/${p?.project.id ?? PROJECT_ID}/safety${q}`;
/** What each state's page loads from: the params, and the answers of the routes. */
export const safetySample = (state: keyof typeof SAFETY_PAGES): { params: Record<string, string>; api: Record<string, unknown> } => ({
  params: { project: PROJECT_ID, ...(state === "again" ? { again: "1" } : {}) }, api: { [at(SAFETY_PAGES[state], state === "again" ? "?again=1" : "")]: SAFETY_PAGES[state] },
});
