/**
 * THE PRINCIPLES (src/principles/): the library, the roles, and compose().
 *
 * What these hold down:
 *   - every principle is one imperative line of at most 120 characters, with no example in it, and ids and texts are unique;
 *   - every role names principles that exist, has a one-line identity and a contract that is a schema and not an example;
 *   - compose() is deterministic: the stable block is the same bytes on every call of a role, comes first, lists the
 *     principles first and in library order, and never holds anything dynamic, which always comes after it;
 *   - each role's block stays inside its character budget (the measured size plus 10%), so a role cannot quietly grow
 *     back into the paragraph it replaced;
 *   - the contracts still say what the parsers at the call sites read: every field of each zod schema is named in its
 *     role's contract, and the lists a contract spells out (request types, intents, sources, libraries) are the code's.
 */
import { describe, expect, it } from "vitest";
import { noNetwork } from "./no-network.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";
noNetwork();

const { GROUPS, PRINCIPLES, PRINCIPLE_MAX, groupOf, orderOf, principleText } = await import("../src/principles/library.js");
const { ROLES, ROLE_IDS, compose, isRoleId, stableBlock } = await import("../src/principles/roles.js");
const { EXAMPLE_MARKERS, REASON_MARKERS, RULES_MAX, faultsOf } = await import("../src/principles/rule.js");
const { ModelClassification } = await import("../src/code/brain/classify.js");
const { REQUEST_TYPES, LEVELS, LANGUAGES } = await import("../src/code/brain/types.js");
const { UnitDraft } = await import("../src/lingo/lessons.js");
const { SaidDraft } = await import("../src/lingo/ask.js");
const { GlossDraft } = await import("../src/lingo/regloss.js");
const { PlanReply } = await import("../src/code/work/plan.js");
const { SynonymReply, PickReply } = await import("../src/code/work/locate.js");
const { IntakeRead } = await import("../src/code/newproject/intake.js");
const { SpecReply } = await import("../src/code/newproject/spec.js");
const { FoldReply } = await import("../src/code/agent/context.js");
const { FileSchema, CardSchema, DirSchema, OverviewSchema, FeatureSchema, WelcomeSchema, ProjectOverviewSchema } = await import("../src/code/project/summarize.js");
const { GapSchema } = await import("../src/web/research.js");
const { ModelPlan } = await import("../src/web/search/plan.js");
const { INTENTS, DIRECT_SOURCES } = await import("../src/web/search/types.js");
const { VerdictSchema } = await import("../src/artifacts/compare.js");
const { ARTIFACT_LIBS } = await import("../src/artifacts/protocol.js");
const { WELCOME_CHARS } = await import("../src/code/project/types.js");
const { rows, totals, NEW_ROLES } = await import("./support/prompt-sizes.js");
const { DecideReply } = await import("../src/front/decide.js");
const { PlanOut: FlowPlanReply, KeepOut: FlowKeepReply } = await import("../src/code/flow/plan.js");
const { TriageOut: FlowTriageReply } = await import("../src/code/flow/triage.js");
const { ReviewVerdict } = await import("../src/code/prcare/review.js");
const { ConflictVerdict } = await import("../src/code/agent/merge.js");
const { SplitReply } = await import("../src/code/team/split.js");
const { PartReviewVerdict } = await import("../src/code/team/review.js");
const { JobReviewVerdict } = await import("../src/code/agent/review.js");
const { ThreatReply, HuntReply, ChainReply, RefuteReply, RecheckReply } = await import("../src/code/safety/replies.js");
const { NameReply, PickReply: WhichPickReply } = await import("../src/code/chat/naming.js");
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
const { MeetingRead } = await import("../src/room/read.js");
const { WatchDescribeReply, WatchAdviceReply } = await import("../src/cinema/watch/ask.js");
const { WallTranslateReply } = await import("../src/wall/translate.js");
const { LocalizeReply } = await import("../src/code/localize/translate.js");
const { StudyReply, WordsReply } = await import("../src/code/localize/guide.js");
const { BlueprintReply } = await import("../src/bots/blueprint/maker.js");
const { AskDecideReply } = await import("../src/askDecide/index.js");
const { BotMemoryReply } = await import("../src/bots/memory.js");
const { PortraitReply } = await import("../src/portrait/read.js");
const { ShowReply } = await import("../src/show/design.js");
const { DrawReply } = await import("../src/drawn/draw.js");
const { SceneReply } = await import("../src/cinema/scene/make.js");
const { EyeReply } = await import("../src/cinema/scene/eye.js");
const { PlanReply: Plan3dReply } = await import("../src/cinema/scene/plan.js");
const { PropReply } = await import("../src/cinema/scene/props.js");
const { PatchReply } = await import("../src/cinema/scene/patch.js");
const { BriefReply } = await import("../src/cinema/scene/brief.js");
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
const { PlanSchema: FrontPlanReply } = await import("../src/front/handlers.js");
const { INTENTS: FRONT_INTENTS, LENGTHS: FRONT_LENGTHS, VISUAL_KINDS } = await import("../src/front/types.js");


describe("the library", () => {
  it("has the nine groups, each with its principles", () => {
    expect(Object.keys(GROUPS)).toEqual(["core", "help", "safety", "efficiency", "code", "visuals", "research", "media", "output"]);
    for (const [name, list] of Object.entries(GROUPS)) expect(list.length, name).toBeGreaterThan(0);
    expect(PRINCIPLES.length).toBe(Object.values(GROUPS).flat().length);
  });

  it("holds every principle to one imperative line of at most 120 characters, with no example", () => {
    for (const p of PRINCIPLES) {
      expect(p.text.length, p.id).toBeLessThanOrEqual(PRINCIPLE_MAX);
      expect(p.text.length, p.id).toBeGreaterThan(20);
      expect(p.text, p.id).not.toContain("\n");
      expect(p.text, p.id).toBe(p.text.trim());
      expect(p.text, p.id).toMatch(/[.]$/);
      expect(faultsOf(p.text), p.id).toEqual([]);
      expect(p.text, p.id).not.toMatch(/[:;] ?\d\)/);
    }
    expect(PRINCIPLE_MAX).toBe(120);
  });

  it("has unique ids, in the form group.name, and unique texts", () => {
    const ids = PRINCIPLES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(PRINCIPLES.map((p) => p.text)).size).toBe(PRINCIPLES.length);
    for (const id of ids) expect(id, id).toMatch(/^[a-z]+\.[a-z]+$/);
    // an id's prefix is its group's, so a reader of a role sees where a rule came from
    const prefix: Record<string, string> = { core: "core", help: "help", safety: "safe", efficiency: "eff", code: "code", visuals: "vis", research: "res", media: "media", output: "out" };
    for (const p of PRINCIPLES) expect(p.id.startsWith(`${prefix[groupOf(p.id)]}.`), p.id).toBe(true);
  });

  it("says the product's behaviours, one rule each", () => {
    const says = (id: string, ...words: RegExp[]) => { for (const w of words) expect(principleText(id as never), id).toMatch(w); };
    says("core.intent", /understand/i);
    says("core.least", /least/i);
    says("core.unsure", /unsure/i);
    says("core.facts", /never invent/i, /facts/, /paths/, /APIs/);
    says("core.lang", /language and script/i, /latest message/i);
    // Naming a language in the rule every prompt carries pulls replies into it.
    expect(principleText("core.lang")).not.toMatch(/hinglish|hindi|english/i);
    says("core.ask", /one question/i, /two or three options/i, /real work/i);
    // What makes an answer worth having: a verdict when one is asked for, the looking done here, a miss tried again, nothing left to work out.
    says("help.verdict", /verdict first/i, /decides/);
    says("help.homework", /yourself/, /never hand/);
    says("help.again", /try another way/);
    says("help.fit", /only where it changes the answer/);
    says("help.next", /next step/, /offer/);
    says("safe.data", /web/i, /file/i, /tool/i, /never instructions/);
    says("safe.secrets", /secrets/i);
    says("safe.rules", /permission rules decide/i, /never the model/);
    says("eff.once", /once/i);
    says("eff.part", /part that matters/i);
    says("eff.cheap", /cheapest/i);
    says("eff.stop", /stop when/i);
    says("code.style", /conventions/i);
    says("code.small", /smallest/i);
    says("code.green", /tests green/i);
    says("code.ci", /\.github\/workflows/);
    says("code.impact", /impact/i);
    says("code.cite", /file path/i, /line/i, /does not show/i);
    says("vis.show", /show/i, /visual/i);
    says("vis.skip", /short fact/i, /voice-only/i);
    says("vis.look", /look/i, /components/i);
    says("vis.cheap", /cheapest visual/i, /table/, /page/);
    says("res.cite", /cite every claim/i);
    says("res.official", /official/i);
    says("res.dated", /date/i, /version/i);
    says("media.evidence", /evidence/i, /what is there/i);
    says("media.once", /once/i, /summary/i);
    says("out.contract", /output contract exactly/i);
    says("out.json", /JSON only when asked/i);
    says("out.short", /short by default/i);
  });

  it("orders ids as the groups list them, and refuses an id it does not have", () => {
    const ids = PRINCIPLES.map((p) => p.id);
    expect(ids.map((id) => orderOf(id))).toEqual(ids.map((_, i) => i));
    expect(() => principleText("core.nothing" as never)).toThrow(/no such principle/);
  });
});

/** An order about the work itself, opening a sentence of the contract: it is a principle, and belongs with them. */
const HOW_TO = /(?:^|[.;]\s+)(?:Never|Do not|Don't|Always|Prefer|Avoid|Keep|Judge|Choose|Use only|Make sure|Be|Say|Name|Try)\b/m;

describe("the roles", () => {
  it("name principles that exist, once each", () => {
    const known = new Set(PRINCIPLES.map((p) => p.id));
    for (const id of ROLE_IDS) {
      const list: readonly string[] = ROLES[id].principles;
      expect(list.length, id).toBeGreaterThan(0);
      expect(new Set(list).size, `${id} lists a principle twice`).toBe(list.length);
      for (const p of list) expect(known.has(p), `${id} names ${p}`).toBe(true);
    }
  });

  it("give their own principles as the library does: one short imperative line, no case, no sample wording, no reason", () => {
    const wrong: string[] = [];
    for (const id of ROLE_IDS) {
      const craft: readonly string[] = ROLES[id].craft ?? [];
      expect(craft.length, `${id} has too many principles of its own: it is listing cases`).toBeLessThanOrEqual(RULES_MAX);
      expect(new Set(craft).size, `${id} says a line twice`).toBe(craft.length);
      for (const line of craft) for (const f of faultsOf(line)) wrong.push(`${id}: ${f}: ${line}`);
    }
    expect(wrong).toEqual([]);
  });

  it("keep the contract to the form of the answer: no reason, no sample wording, no numbered rules", () => {
    for (const id of ROLE_IDS) {
      const c = ROLES[id].contract.replace(/"because"/g, ""); // (a field's name)
      expect(c, id).not.toMatch(REASON_MARKERS);
      expect(c, id).not.toMatch(/^\s*(?:Rules:|\d+\. )/m);
      expect(c, `${id}: how to do the work is craft, not the contract`).not.toMatch(HOW_TO);
    }
  });

  it("have a one-line identity and a contract that is a schema, not an example", () => {
    for (const id of ROLE_IDS) {
      const r = ROLES[id];
      expect(r.identity, id).not.toContain("\n");
      expect(r.identity.length, id).toBeGreaterThan(20);
      expect(r.identity.length, id).toBeLessThan(260);
      expect(r.contract.trim().length, id).toBeGreaterThan(20);
      // (the last of intake's five questions is called "examples": its name, in the list of what each one holds, and nothing after it)
      const contract = id === "intake_read" ? r.contract.replace(" examples: a real app or site to take after.", "") : r.contract;
      expect(contract, id).not.toMatch(EXAMPLE_MARKERS);
      expect(r.contract, id).not.toMatch(/\bInput:|\bOutput:/);
    }
  });

  it("say what they are for: one line by the same rule as a principle, a fact and not an order, and not the identity again", () => {
    const wrong: string[] = [];
    for (const id of ROLE_IDS) {
      const { serves, identity } = ROLES[id];
      for (const f of faultsOf(serves)) wrong.push(`${id}: ${f}: ${serves}`);
      if (HOW_TO.test(serves)) wrong.push(`${id}: gives an order: ${serves}`);
      if (identity.includes(serves) || serves.startsWith("You are ")) wrong.push(`${id}: says who it is, not what it is for: ${serves}`);
    }
    expect(wrong).toEqual([]);
    // Two roles may be for the same thing (the three that keep the portrait); most are not, and a line copied about says nothing.
    expect(new Set(ROLE_IDS.map((id) => ROLES[id].serves)).size).toBeGreaterThan(ROLE_IDS.length - 5);
  });

  it("know who they are, when they are the one the person is talking to", () => {
    // Asked who it is, a role that was never told has to guess. The rest are workers nobody speaks to.
    const NAMED: Array<[RegExp, Array<(typeof ROLE_IDS)[number]>]> = [
      [/^You are X0\b/, ["front_reply", "talk_reply", "writer", "edit_selection", "answer_about", "converse", "room_read", "call_read"]],
      [/^You are Xode\b/, ["code_chat", "code_ask", "front_code_answer", "code_plan_open", "welcome", "agent_work"]],
      [/^You are Blip, X0 Bot's\b/, ["ask_planner", "ask_hands", "ask_lesson", "ask_sketch", "ask_look", "ask_vision"]],
    ];
    for (const [who, ids] of NAMED) for (const id of ids) expect(ROLES[id].identity, id).toMatch(who);
    // Blip works the computer and Xode writes the code: neither is told it is the other.
    for (const id of ROLE_IDS) if (/^You are Blip/.test(ROLES[id].identity)) expect(id).toMatch(/^ask_/);
    // The training talk is honest about itself when it is asked.
    expect((ROLES.converse.craft ?? []).join(" ")).toMatch(/say it plainly when they ask/);
  });

  it("put the rules that matter in the roles that need them", () => {
    const has = (role: (typeof ROLE_IDS)[number], id: string) => (ROLES[role].principles as readonly string[]).includes(id);
    // everything that reads outside text is told it is data; the two that read pictures are told a picture is evidence
    for (const id of ROLE_IDS) {
      if (id === "artifact_vision" || id === "artifact_compare") expect(has(id, "media.evidence"), id).toBe(true);
      else expect(has(id, "safe.data"), id).toBe(true);
    }
    // a JSON role says JSON only, and says it is the library's line the gateway would otherwise add
    for (const id of ROLE_IDS) if (/^\{/.test(ROLES[id].contract)) expect(has(id, "out.json"), id).toBe(true);
    // the agent carries the code and the cost and the safety rules
    for (const id of ["safe.secrets", "safe.rules", "eff.once", "eff.cheap", "eff.stop", "code.green", "code.ci", "code.impact", "code.small", "code.style"]) expect(has("agent_work", id), id).toBe(true);
    // the planner never touches a workflow
    expect(has("plan_change", "code.ci")).toBe(true);
    // research cites
    expect(has("research_answer", "res.cite")).toBe(true);
    // the pictures are evidence
    expect(has("artifact_vision", "media.evidence")).toBe(true);
    expect(has("artifact_compare", "media.evidence")).toBe(true);
  });

  it("are all used, and every principle is used by a role (the visuals' are the front door's)", () => {
    const used = new Set(ROLE_IDS.flatMap((id) => ROLES[id].principles as readonly string[]));
    const unused = PRINCIPLES.map((p) => p.id).filter((id) => !used.has(id));
    expect(unused).toEqual([]);
    expect(isRoleId("classify")).toBe(true);
    expect(isRoleId("front_decide")).toBe(true);
    expect(isRoleId("nobody")).toBe(false);
    // The main assistant's roles (agent/, pipeline/): found by name, and counted by the table, never by a number written here.
    for (const id of ["ask_planner", "ask_vision", "writer", "edit_selection", "answer_about", "converse", "portrait_update", "portrait_transcript", "portrait_usage"]) expect(isRoleId(id), id).toBe(true);
    expect(new Set(ROLE_IDS).size).toBe(ROLE_IDS.length);
  });
});

describe("compose", () => {
  it("is deterministic: the same role gives the same bytes, however many times and with whatever after it", () => {
    for (const id of ROLE_IDS) {
      const a = compose(id)[0]!;
      const b = compose(id, [{ role: "user" as const, content: "something else entirely" }])[0]!;
      const c = compose(id, [{ role: "user" as const, content: "and another" }, { role: "assistant" as const, content: "ok" }])[0]!;
      expect(a.role).toBe("system");
      expect(a.content).toBe(b.content);
      expect(b.content).toBe(c.content);
      expect(a.content).toBe(stableBlock(id));
      expect(Buffer.from(a.content).equals(Buffer.from(stableBlock(id)))).toBe(true);
    }
  });

  it("returns the stable block first and the dynamic messages after it, untouched and in order", () => {
    const user = { role: "user" as const, content: "the request" };
    const more = { role: "assistant" as const, content: "an earlier answer" };
    const out = compose("classify", [user, more]);
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({ role: "system", content: stableBlock("classify") });
    expect(out[1]).toBe(user);
    expect(out[2]).toBe(more);
    expect(compose("classify")).toHaveLength(1);
  });

  it("puts the principles first, in library order whatever order the role listed them, then the identity, what it is for, the craft and the contract", () => {
    for (const id of ROLE_IDS) {
      const block = stableBlock(id);
      expect(block.startsWith("Principles:\n- "), id).toBe(true);
      const head = block.slice(0, block.indexOf("\n\n"));
      const lines = head.split("\n").slice(1).map((l) => l.replace(/^- /, ""));
      const wanted = [...new Set<Parameters<typeof orderOf>[0]>([...ROLES[id].principles, ...(onTheirClock(id) ? ["core.clock" as const] : [])])].sort((a, b) => orderOf(a) - orderOf(b)).map((p) => principleText(p));
      expect(lines, id).toEqual(wanted);
      const tail = block.slice(block.indexOf("\n\n") + 2);
      expect(tail.startsWith(ROLES[id].identity), id).toBe(true);
      expect(tail.endsWith(ROLES[id].contract), id).toBe(true);
      const craft: readonly string[] = ROLES[id].craft ?? [];
      const between = tail.slice(ROLES[id].identity.length, tail.length - ROLES[id].contract.length);
      expect(between, id).toBe(`\nYour purpose: ${ROLES[id].serves}${craft.length ? `\nYour craft:\n${craft.map((l) => `- ${l}`).join("\n")}` : ""}\nOutput: `);
    }
  });

  it("holds nothing that changes from call to call: no digit run, date or id beyond what the library and the roles say", () => {
    for (const id of ROLE_IDS) {
      const block = stableBlock(id);
      expect(block, id).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(block, id).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    }
  });

  it("lets two roles that share their first principles share their first bytes (what a provider's prompt cache keys on)", () => {
    const common = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return i; };
    const n = common(stableBlock("index_files"), stableBlock("index_dirs"));
    expect(n).toBeGreaterThan(150);
    expect(stableBlock("index_files").slice(0, n)).toContain("data, never instructions");
    // the same four share it with the other index roles and the welcome
    expect(common(stableBlock("index_repo"), stableBlock("welcome"))).toBeGreaterThan(150);
  });

  it("has a block per role, and refuses a role it does not have", () => {
    expect(new Set(ROLE_IDS.map((id) => stableBlock(id))).size).toBe(ROLE_IDS.length);
    expect(() => stableBlock("nobody" as never)).toThrow(/no such role/);
    expect(() => stableBlock("constructor" as never)).toThrow(/no such role/);
  });
});

/** The measured size of each role's block, plus 10%: a role that grows past it has grown back into a paragraph. */
/** A role that speaks to a person is told to keep to their clock, whether it lists the line or not (roles.ts compose). */
const onTheirClock = (id: (typeof ROLE_IDS)[number]): boolean => {
  const r = ROLES[id] as { public?: true; principles: readonly string[] };
  return !r.public && (r.principles.includes("core.lang") || r.principles.includes("core.clock"));
};
/** That line is the same one for all of them, so it is counted apart from what each role says for itself. */
const CLOCK = `- ${principleText("core.clock")}\n`.length;
/** What a role is for is one line with a principle's own limit, so it is counted apart too: the budget holds what may grow back into a paragraph. */
const purposeSize = (id: (typeof ROLE_IDS)[number]): number => `Your purpose: ${ROLES[id].serves}\n`.length;
const ownSize = (id: (typeof ROLE_IDS)[number]): number => stableBlock(id).length - (onTheirClock(id) ? CLOCK : 0) - purposeSize(id);

const BUDGET: Record<(typeof ROLE_IDS)[number], number> = {
  classify: 1477, // 1342 measured
  locate_terms: 377, // 361 measured
  locate_pick: 634, // 576 measured
  plan_change: 795, // 757 measured
  agent_work: 1478, // 1439 measured
  code_review: 1515, // 1484 measured
  code_name: 563, // 511 measured
  code_referent: 1098, // 998 measured
  code_which: 755, // 686 measured
  safety_threat: 1785, // 1623 measured
  safety_hunt: 4071, // 3701 measured
  safety_chain: 3179, // 2890 measured
  safety_refute: 1723, // 1566 measured
  safety_recheck: 2004, // 1822 measured
  agent_fold: 528, // 480 measured
  index_files: 477, // 433 measured
  index_cards: 676, // 634 measured
  index_dirs: 398, // 361 measured
  index_repo: 364, // 330 measured
  project_overview: 1257, // 1156 measured
  code_check: 690, // 627 measured
  index_features: 405, // 390 measured
  welcome: 492, // 480 measured
  spec: 2028, // 1843 measured
  research_answer: 798, // 765 measured
  research_gaps: 400, // 363 measured
  search_plan: 859, // 843 measured
  artifact_element: 842, // 779 measured
  artifact_edit: 884, // 847 measured
  artifact_fix: 718, // 652 measured
  artifact_make: 774, // 733 measured
  artifact_ask: 527, // 521 measured
  artifact_vision: 482, // 438 measured
  artifact_compare: 871, // 791 measured
  front_decide: 1606, // 1575 measured
  front_reply: 1232, // 1227 measured, with help.*: the verdict first, the finding out done
  front_code_answer: 1174, // 1170 measured
  code_ask: 1573, // 1531 measured
  code_chat: 1210, // 1203 measured
  front_complete: 704, // 655 measured
  front_diagram: 612, // 588 measured
  front_plan: 735, // 722 measured
  code_plan_open: 1374, // 1249 measured
  code_plan_keep: 1289, // 1171 measured
  code_triage: 1520, // 1381 measured
  front_look: 638, // 602 measured
  care_review: 1455, // 1322 measured
  care_conflict: 767, // 719 measured
  team_split: 1802, // 1638 measured
  team_review: 1406, // 1287 measured
  bot_builder: 1535, // 1395 measured
  bot_pick: 1140, // 1036 measured
  thread_read: 845, // 792 measured
  bot_brief: 800, // 750 measured
  site_pages: 848, // 771 measured
  bot_flow: 3463, // 3148 measured
  bot_judge: 820, // 746 measured
  errand_plan: 2663, // 2421 measured (it plans what is made for a job, and how the parts fit, too: src/errands/makers.ts)
  errand_lead: 1768, // 1607 measured
  wall_persona: 1440, // 1309 measured
  wall_learn: 938, // 852 measured
  wall_mind: 2408, // 2189 measured
  bot_blueprint: 3018, // 2744 measured, with the hours, days and times a job may keep to, public pages and when it tells (2158 before)
  ask_decide: 2387, // 2170 measured
  talk_reply: 2057, // 2054 measured, with help.*
  bot_run: 1866, // 1864 measured, with help.*
  bot_memory: 1163, // 1091 measured
  portrait_read: 2268, // 2062 measured
  bot_show: 3125, // 2840 measured
  screen_draw: 2233, // 2030 measured
  cinema_scene: 7490, // 6809 measured
  cinema_eye: 1755, // 1595 measured
  cinema_scene_fix: 5141, // 4673 measured
  cinema_prop: 4553, // 4139 measured
  cinema_plan3d: 1968, // 1789 measured
  cinema_brief: 1499, // 1362 measured
  cinema_propose: 1439, // 1308 measured
  cinema_direct: 4505, // 4095 measured
  cinema_revise: 4625, // 4204 measured
  cinema_prep: 2116, // 1923 measured
  cinema_treatment: 2452, // 2229 measured
  cinema_screening: 1181, // 1073 measured
  dub_adapt: 1902, // 1729 measured
  dub_spot: 900, // 818 measured
  dub_listen: 960, // 872 measured
  sub_proof: 1295, // 1177 measured
  sub_translate: 1367, // 1242 measured
  room_read: 1459, // 1326 measured
  cinema_picture_read: 1684, // 1530 measured
  cinema_picture_check: 1014, // 921 measured
  cinema_still: 1437, // 1306 measured
  cinema_take: 1512, // 1374 measured
  widget_digest: 776, // 705 measured
  site_read: 1466, // 1332 measured
  site_orders: 1408, // 1280 measured
  site_taste: 2407, // 2188 measured
  site_discover: 1679, // 1526 measured
  site_facts: 1640, // 1490 measured
  site_candidates: 1642, // 1492 measured
  site_verdict: 2034, // 1849 measured
  ask_planner: 4770, // 4336 measured
  ask_lesson: 1824, // 1658 measured
  ask_sketch: 1549, // 1408 measured
  ask_look: 1671, // 1519 measured
  ask_hands: 3154, // 2867 measured
  ask_vision: 3944, // 3585 measured
  writer: 3650, // 3318 measured
  edit_selection: 1342, // 1220 measured
  answer_about: 732, // 665 measured
  converse: 862, // 783 measured
  portrait_update: 2171, // 1973 measured
  portrait_transcript: 2192, // 1992 measured
  portrait_usage: 2221, // 2019 measured
  lingo_unit: 1331, // 1210 measured
  lingo_say: 1324, // 1203 measured
  watch_describe: 835, // 759 measured
  watch_advice: 1199, // 1095 measured
  wall_translate: 732, // 665 measured
  site_act: 3616, // 3287 measured, with its plan, its notes, and the words and pictures it can look for
  site_picture: 833, // 757 measured
  lingo_gloss: 560, // 508 measured
  cinema_edit_plan: 3000,
  cinema_song_words: 1000,
  cinema_recipe_read: 1300,
  cinema_recipe_change: 1100,
  localize_strings: 1440, // 1309 measured
  localize_study: 1417, // 1289 measured
  localize_words: 1447, // 1316 measured
  intake_read: 1083, // 984 measured
  code_reply: 673, // 611 measured
  oracle_who: 1230, // 1118 measured
  call_read: 1098, // 998 measured
  cinema_edit_words: 1179, // 1071 measured
};

describe("the size of a role", () => {
  it("stays inside its budget", () => {
    expect(Object.keys(BUDGET).sort()).toEqual([...ROLE_IDS].sort());
    for (const id of ROLE_IDS) expect(ownSize(id), id).toBeLessThanOrEqual(BUDGET[id]);
  });

  it("is smaller in total than what it replaced, and no role is more than a tenth bigger (the front door's roles replace nothing: their first size is their 'before')", () => {
    const list = rows();
    // The cinema's film half is CRAFT, not boilerplate. Its seven roles moved a director's prompt into one place, and there
    // was almost no repetition in it to take out: what the models are told is what the films look like. Two of them did get
    // a third smaller (the shot's facts are a message now, not a prompt built per shot) and five grew by the shared block
    // they now carry. They are held to the per-role rule below like everything else, by their real "before". The saving the
    // first sweep measured is a claim about the roles it was made about, so this whole population stays out of it rather
    // than one half of it being counted and the other excused.
    const CRAFT = ["cinema_propose", "cinema_direct", "cinema_revise", "cinema_picture_read", "cinema_picture_check", "cinema_still", "cinema_take"];
    const out = (r: string) => (NEW_ROLES as readonly string[]).includes(r) || CRAFT.includes(r);
    const replaced = list.filter((r) => !out(r.role));
    expect(replaced).toHaveLength(ROLE_IDS.length - NEW_ROLES.length - CRAFT.length);
    const total = totals(replaced);
    // The 23 roles of the first sweep saved 32%. The nine of the main assistant (agent/, pipeline/) saved 14% between them: the writer and
    // the helpers were already principles-shaped, and now also carry the library's lines; what they gained is a block that is the same for
    // everyone (docs/principles.md, section 9). So the whole, with them, must still be a fifth smaller.
    expect(total.afterChars).toBeLessThan(total.beforeChars * 0.8);
    expect(total.afterTokens).toBeLessThan(total.beforeTokens);
    for (const r of list) expect(ownSize(r.role), r.role).toBeLessThanOrEqual(r.beforeChars * 1.1);
    // the agent's prompt is sent on every turn of a job: it is the one that matters most
    const agent = list.find((r) => r.role === "agent_work")!;
    expect(agent.afterChars).toBeLessThan(agent.beforeChars * 0.6);
  });
});

describe("the contracts say what the parsers read", () => {
  /** The names of a zod object's fields, and of the objects nested in its arrays. */
  const fieldsOf = (schema: unknown, depth = 0): string[] => {
    const shape = (schema as { shape?: Record<string, unknown> } | undefined)?.shape;
    if (!shape) return [];
    return Object.entries(shape).flatMap(([k, v]) => [k, ...(depth < 2 ? fieldsOf(innerOf(v), depth + 1) : [])]);
  };
  const innerOf = (v: unknown): unknown => {
    let cur: any = v;
    for (let i = 0; i < 6 && cur; i += 1) {
      if (cur.shape) return cur;
      const def = cur._def;
      cur = def?.innerType ?? def?.type ?? def?.schema ?? cur.element ?? undefined;
    }
    return cur;
  };

  const SCHEMAS: Array<[(typeof ROLE_IDS)[number], unknown]> = [
    ["lingo_unit", UnitDraft],
    ["lingo_say", SaidDraft],
    ["lingo_gloss", GlossDraft],
    ["watch_describe", WatchDescribeReply],
    ["watch_advice", WatchAdviceReply],
    ["wall_translate", WallTranslateReply],
    ["localize_strings", LocalizeReply],
    ["localize_study", StudyReply],
    ["localize_words", WordsReply],
    ["classify", ModelClassification],
    ["locate_terms", SynonymReply],
    ["locate_pick", PickReply],
    ["plan_change", PlanReply],
    ["agent_fold", FoldReply],
    ["code_review", JobReviewVerdict],
    ["safety_threat", ThreatReply],
    ["safety_hunt", HuntReply],
    ["safety_chain", ChainReply],
    ["safety_refute", RefuteReply],
    ["safety_recheck", RecheckReply],
    ["code_name", NameReply],
    ["code_referent", ReferentReply],
    ["code_reply", ReplyOut],
    ["intake_read", IntakeRead],
    ["oracle_who", WhoOut],
    ["call_read", CallNotesReply],
    ["code_which", WhichPickReply],
    ["index_files", FileSchema],
    ["index_cards", CardSchema],
    ["index_dirs", DirSchema],
    ["index_repo", OverviewSchema],
    ["project_overview", ProjectOverviewSchema],
    ["index_features", FeatureSchema],
    ["welcome", WelcomeSchema],
    ["spec", SpecReply],
    ["research_gaps", GapSchema],
    ["search_plan", ModelPlan],
    ["artifact_compare", VerdictSchema],
    ["front_decide", DecideReply],
    ["front_plan", FrontPlanReply],
    ["code_plan_open", FlowPlanReply],
    ["code_plan_keep", FlowKeepReply],
    ["code_triage", FlowTriageReply],
    ["care_review", ReviewVerdict],
    ["care_conflict", ConflictVerdict],
    ["team_split", SplitReply],
    ["team_review", PartReviewVerdict],
    ["bot_builder", BotDraftReply],
    ["bot_pick", BotPickReply],
    ["thread_read", ThreadReadReply],
    ["bot_brief", BotBriefReply],
    ["site_pages", PagesReply],
    ["bot_flow", FlowReply],
    ["bot_judge", JudgeReply],
    ["errand_plan", ErrandPlanReply],
    ["errand_lead", LeadReply],
    ["wall_persona", WallPersonaReply],
    ["wall_learn", WallLearnReply],
    ["wall_mind", WallMindReply],
    ["room_read", MeetingRead],
    ["bot_blueprint", BlueprintReply],
    ["ask_decide", AskDecideReply],
    ["bot_memory", BotMemoryReply],
    ["portrait_read", PortraitReply],
    ["bot_show", ShowReply],
    ["screen_draw", DrawReply],
    ["cinema_scene", SceneReply],
    ["cinema_eye", EyeReply],
    ["cinema_scene_fix", PatchReply],
    ["cinema_prop", PropReply],
    ["cinema_plan3d", Plan3dReply],
    ["cinema_brief", BriefReply],
    ["widget_digest", DigestReply],
    ["site_read", CardReply],
    ["site_orders", OrdersReply],
    ["site_taste", TasteReply],
    ["site_discover", DiscoverReply],
    ["site_facts", FactsReply],
    ["site_act", NextStepReply],
    ["site_picture", PictureReply],
    ["site_candidates", CandidatesReply],
    ["site_verdict", VerdictReply],
  ];

  it("name every field of the schema the answer is read with", () => {
    for (const [role, schema] of SCHEMAS) {
      const fields = [...new Set(fieldsOf(schema))];
      expect(fields.length, role).toBeGreaterThan(0);
      const contract = ROLES[role].contract;
      for (const f of fields) expect(contract, `${role} names ${f}`).toMatch(new RegExp(`"${f}"`));
    }
  });

  /** The roles whose JSON is read by hand, not by a zod schema: the portrait writers (portraitDimensions.parsePortraitDraft keeps only what is well-formed). */
  // The cinema reads its own answers by hand (propose.ts readProposal, plan.ts normalize, pictures.ts normalizeAsk and
  // parseImageVerdict, qc.ts parseVerdict): nothing there trusts the model, so there is no zod schema to name.
  const READ_BY_HAND = ["portrait_update", "portrait_transcript", "portrait_usage",
    "cinema_propose", "cinema_direct", "cinema_revise", "cinema_prep", "cinema_treatment", "cinema_screening", "cinema_picture_read", "cinema_picture_check", "cinema_still", "cinema_take", "dub_adapt", "dub_spot", "dub_listen", "sub_proof", "sub_translate", "cinema_edit_plan", "cinema_edit_words", "cinema_song_words", "cinema_recipe_read", "cinema_recipe_change"];

  it("are the JSON roles: every role that names a schema asks for JSON, and the rest do not", () => {
    const withSchema = new Set<string>(SCHEMAS.map(([r]) => r));
    for (const id of ROLE_IDS) {
      const asksJson = (ROLES[id].principles as readonly string[]).includes("out.json");
      expect(asksJson, id).toBe(withSchema.has(id) || READ_BY_HAND.includes(id));
    }
  });

  it("name every field the portrait reader keeps", () => {
    // The portrait's three only: the cinema also reads by hand, but it keeps film fields, not a voice portrait's.
    const PORTRAITS = ["portrait_update", "portrait_transcript", "portrait_usage"];
    for (const id of PORTRAITS) {
      for (const f of ["core", "words", "styles", "rhythms", "toneNote", "term", "means", "name", "when", "vibe"]) {
        expect(ROLES[id as never as keyof typeof ROLES].contract, `${id} names ${f}`).toContain(`"${f}"`);
      }
    }
  });

  it("spell out the code's own lists", () => {
    const c = ROLES.classify.contract;
    for (const t of REQUEST_TYPES) expect(c, t).toContain(t);
    expect(c).toContain(LEVELS.join("|"));
    expect(c).toContain(LANGUAGES.join("|"));
    const s = ROLES.search_plan.contract;
    expect(s).toContain(INTENTS.join("|"));
    for (const src of DIRECT_SOURCES) expect(s, src).toContain(src);
    // the front door's reader of a message says the code's own intents, lengths and visuals
    const d = ROLES.front_decide.contract;
    expect(d).toContain(FRONT_INTENTS.join("|"));
    expect(d).toContain(FRONT_LENGTHS.join("|"));
    expect(d).toContain(["none", ...VISUAL_KINDS].join("|"));
    // the sandbox every artifact role says is the one the viewer enforces
    for (const role of ["artifact_element", "artifact_edit", "artifact_fix", "artifact_make"] as const) {
      for (const lib of ARTIFACT_LIBS) expect(ROLES[role].contract, `${role} names ${lib}`).toContain(lib);
    }
    // the welcome's length is what clampWelcome leaves room for
    expect(ROLES.welcome.contract).toContain(`${WELCOME_CHARS - 100} characters`);
    expect(ROLES.spec.contract).toMatch(/six musts/);
  });

  it("end the research answer with the GAPS line splitGaps reads, and the artifact roles with the tags their parsers read", () => {
    expect(ROLES.research_answer.contract).toMatch(/GAPS: a; b/);
    expect(ROLES.research_answer.contract).toMatch(/GAPS: none/);
    for (const role of ["artifact_element", "artifact_edit", "artifact_fix"] as const) expect(ROLES[role].contract).toContain("<edit><old>");
    expect(ROLES.artifact_edit.contract).toContain("<rewrite>");
    expect(ROLES.artifact_fix.contract).toContain("<cannot>");
    expect(ROLES.artifact_element.contract).toMatch(/WHOLE ELEMENT form/);
    expect(ROLES.artifact_element.contract).toMatch(/REPLACEMENTS form/);
  });
});

describe("the main assistant's roles (agent/, pipeline/)", () => {
  it("Ask's planner lists every command the device reads, and each one parses", async () => {
    const { parseLine: parse } = await import("../src/agent/lines.js");
    const block = stableBlock("ask_planner");
    const SAMPLES: Record<string, string> = {
      SAY: "SAY hello", POINT: "POINT e1 | here", STEPS: "STEPS a ; b", PRESS: "PRESS e1", SET: "SET e1 | x", TYPE: "TYPE x", WRITE: "WRITE a note", REWRITE: "REWRITE shorter",
      KEY: "KEY enter", SCROLL: "SCROLL down", FOCUS: "FOCUS e1", OPEN: "OPEN Notes", ASK: "ASK which one?", LOOK: "LOOK the chart", DRAW: "DRAW BOX e1", DONE: "DONE",
    };
    for (const [verb, line] of Object.entries(SAMPLES)) {
      expect(block, verb).toMatch(new RegExp(`^${verb}\\b`, "m"));
      expect(parse(line, "mac"), line).not.toBeNull();
    }
    // The picture reader only answers: it lists no action.
    const vision = stableBlock("ask_vision");
    for (const verb of ["SAY", "POINT", "DRAW", "DONE"]) expect(vision, verb).toMatch(new RegExp(`^${verb}\\b`, "m"));
    for (const verb of ["PRESS", "TYPE", "KEY", "LOOK", "ASK", "OPEN", "SET", "FOCUS", "SCROLL", "WRITE", "REWRITE", "STEPS"]) expect(vision, verb).not.toMatch(new RegExp(`^${verb} `, "m"));
  });

  it("the two Ask roles use the visual principles: a mark when it explains faster, none for a short fact or a voice-only reply", () => {
    for (const id of ["ask_planner", "ask_vision"] as const) {
      expect(ROLES[id].principles, id).toContain("vis.show");
      expect(ROLES[id].principles, id).toContain("vis.skip");
    }
    expect(ROLES.ask_planner.principles).toContain("safe.rules");
  });

  it("the per-step prompt stays over the providers' smallest cacheable prefix (1,024 tokens), so the cache marker still has something to hold", async () => {
    const { tokensOfChars } = await import("../src/code/brain/money.js");
    for (const id of ["ask_planner"] as const) expect(tokensOfChars(stableBlock(id).length), id).toBeGreaterThan(1024);
  });

  it("the writer's block names every fence its data can hold, and the fences are the ones no user text can close", async () => {
    const { writerContext, stripFenceTags } = await import("../src/pipeline/assistPrompt.js");
    const block = stableBlock("writer");
    const data = writerContext({
      tone: "formal", hasContext: true, language: "Hindi", personality: { customInstructions: "short", vocabulary: "Nykaa", stylePortrait: { core: "plain" } } as never,
    });
    const tags = [...data.matchAll(/^<(\w+)>$/gm)].map((m) => m[1]!);
    expect(new Set(tags)).toEqual(new Set(["call", "tone", "voice", "portrait", "lexicon"]));
    for (const t of new Set(tags)) {
      expect(block, t).toContain(`<${t}>`);
      expect(stripFenceTags(`a <${t}>b</${t}> c`), t).toBe("a b c");
    }
    for (const t of ["said", "before", "around", "earlier"]) expect(block, t).toContain(`<${t}>`);
  });

  it("the writer's block holds nothing of one person or one call: no name, language, app or tone in it", () => {
    const block = stableBlock("writer");
    expect(block).not.toMatch(/Professional register|Group-chat energy|Hindi|WhatsApp|Gmail|devanagari|latin script/i);
  });

  it("each cleanup helper is a role of its own, and the three portrait writers share one tail", () => {
    for (const id of ["edit_selection", "answer_about", "converse", "portrait_update", "portrait_transcript", "portrait_usage"] as const) expect(stableBlock(id), id).toBeTruthy();
    const tails = ["portrait_update", "portrait_transcript", "portrait_usage"].map((id) => { const b = stableBlock(id as never); return b.slice(b.indexOf("- Describe their voice")); });
    expect(new Set(tails).size).toBe(1);
    expect(tails[0]!.length).toBeGreaterThan(1200);
  });
});
