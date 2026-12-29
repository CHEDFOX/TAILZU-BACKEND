/**
 * XODE FROM TALK, WITH NOTHING SET UP FIRST (docs/talk-door.md 6f).
 *
 *   - GitHub not connected: an ask about their code is answered, with the card to connect it under the words.
 *   - GitHub connected: their repos are the router's to pick from beside their projects; one picked is added as a project there
 *     and then, and the work goes on in it. Nobody picks projects first.
 *   - Several it could be and the words named none: "Which project is this for?", once, with them to tap; the tap runs the ask
 *     it was about, whole, in that project.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { decide } = await import("../src/front/decide.js");
const { buildTierTable } = await import("../src/code/brain/tiers.js");
const { ctx, model, decideJson } = await import("./front-rig.js");
const { createFront, CONNECT_GITHUB_URL } = await import("../src/front/index.js");
const { MemoryFrontStore } = await import("../src/front/store.js");
const { Guard } = await import("../src/guard/index.js");
const { MemoryCodeStore } = await import("../src/code/store.js");
const { tapsOf, CONNECT_GITHUB_LINE } = await import("../src/routes/ask/front.js");

const tiers = buildTierTable();
const deps = (call: ReturnType<typeof model>) => ({ call: call.call, tiers, fx: 88, jobBudgetPaise: 3000 });

const MINE = [
  { id: "11111111-1111-4111-8111-111111111111", name: "aanya/storefront" },
  { id: "22222222-2222-4222-8222-222222222222", name: "aanya/api-server" },
];

describe("GitHub not connected: the card to connect it", () => {
  it("an ask about their code is answered, and marked for the card", async () => {
    const m = model(() => decideJson({ intent: "code_task", confidence: 0.9 }));
    const d = await decide("the cart total in my shop's code rounds wrong, fix it", ctx({ github: "none", xode: true }), deps(m));
    expect(d.connect).toBe("github");
    expect(d.reasons).toContain("github:connect");
    // Still answered: the words help now, and the card makes the next time a change.
    expect(d.intent).toBe("answer");
    expect(d.clarify).toBeUndefined();
  });

  it("a question about anything else gets no card", async () => {
    const m = model(() => decideJson({ intent: "answer", confidence: 0.9 }));
    expect((await decide("what is the capital of France?", ctx({ github: "none" }), deps(m))).connect).toBeUndefined();
    // Connected (no `github: "none"`): no card either.
    expect((await decide("fix the cart total", ctx({ xode: true }), deps(m))).connect).toBeUndefined();
  });

  it("Talk draws it as a button to Xode's connect step, under the answer and a line saying what it does", () => {
    const decision = { connect: "github" } as never;
    const talk = tapsOf(decision, { text: "Round once, at the end.", artifacts: [], offers: [], notes: [], paise: 3, ms: 1 } as never, true);
    expect(talk.result.text).toBe(`Round once, at the end.\n\n${CONNECT_GITHUB_LINE}`);
    expect(talk.answer).toEqual({ opens: [{ label: "Connect GitHub", url: CONNECT_GITHUB_URL }] });
    // Any other caller: the words only.
    expect(tapsOf(decision, { text: "x", artifacts: [], offers: [], notes: [], paise: 0, ms: 0 } as never, false).answer).toBeUndefined();
  });
});

describe("which project, asked once", () => {
  it("a change from Xobe, several it could be, none named: the question, with each to tap", async () => {
    const m = model(() => decideJson({ intent: "code_task", confidence: 0.9, projects: [] }));
    const d = await decide("fix the login bug", ctx({ projects: MINE }), deps(m));
    expect(d.clarify).toEqual({ question: "Which project is this for?", options: ["storefront", "api-server"] });
    expect(d.pickFrom).toEqual(MINE);
    expect(d.reasons).toContain("project:which");
    const talk = tapsOf(d, { clarify: d.clarify, artifacts: [], offers: [], notes: [], paise: 0, ms: 0 } as never, true);
    expect(talk.result.text).toBe("Which project is this for?");
    const choice = talk.answer?.show?.blocks[0] as { type: string; options: Array<{ label: string }>; multi: boolean };
    expect(choice).toMatchObject({ type: "choice", multi: false, options: [{ label: "storefront" }, { label: "api-server" }] });
  });

  it("a question about code that names none is not asked about: it is answered across them, as before", async () => {
    const m = model(() => decideJson({ intent: "answer", confidence: 0.9, projects: [] }));
    expect((await decide("what changed this week?", ctx({ projects: MINE }), deps(m))).pickFrom).toBeUndefined();
  });
});

describe("GitHub connected: their repos, added when picked", () => {
  const rig = async (o: { repos?: Array<{ id: number; fullName: string }>; answers: Array<{ intent: string; projects: string[] }> }) => {
    const store = new MemoryCodeStore();
    await store.upsertInstallation("alice", { installationId: 101, accountLogin: "aanya", accountType: "User", repositorySelection: "all", githubUserId: 7, githubLogin: "aanya" });
    const repos = (o.repos ?? [{ id: 501, fullName: "aanya/storefront" }, { id: 502, fullName: "aanya/api-server" }])
      .map((r) => ({ ...r, private: true, defaultBranch: "main", archived: false }));
    const github = { listRepos: async () => ({ repos, truncated: false }) };
    let n = 0;
    const m = model(() => decideJson({ confidence: 0.9, ...o.answers[Math.min(n++, o.answers.length - 1)]! }));
    const added: string[] = [];
    const brain = { added: async (_u: string, p: { fullName: string }) => { added.push(p.fullName); return true; }, open: async () => ({ status: async () => ({ welcome: "" }) }) };
    const front = createFront({
      force: true, store: new MemoryFrontStore(), guard: new Guard(), call: m.call,
      code: { store, github, oauth: null, oauthWanted: false, brain, approvals: null } as never,
    })!;
    return { store, front, m, added };
  };

  it("shows the router their repos, and adds the one it picked as a project, its first read started", async () => {
    const r = await rig({ answers: [{ intent: "code_task", projects: ["aanya/storefront"] }] });
    const d = await r.front.decide("the cart total in storefront rounds wrong, fix it", ctx());
    expect(JSON.stringify(r.m.sent)).toContain("aanya/api-server");
    const projects = await r.store.listProjects("alice");
    expect(projects.map((p) => p.fullName)).toEqual(["aanya/storefront"]);
    expect(d.projects).toEqual([projects[0]!.id]);
    expect(d.intent).toBe("code_task");
    expect(r.added).toEqual(["aanya/storefront"]);
    // Picked again: the same project, not a second.
    await r.front.decide("and the tax line too, in storefront", ctx());
    expect((await r.store.listProjects("alice")).length).toBe(1);
  });

  it("one repo and a change to code: that one, without asking", async () => {
    const r = await rig({ repos: [{ id: 501, fullName: "aanya/storefront" }], answers: [{ intent: "code_task", projects: [] }] });
    const d = await r.front.decide("the cart total rounds wrong in the checkout code, fix it", ctx({ xode: true }));
    expect(d.reasons).toContain("project:only_one");
    expect(d.projects).toEqual([(await r.store.listProjects("alice"))[0]!.id]);
  });

  it("nothing connected: no repos read, and the card is asked for", async () => {
    const store = new MemoryCodeStore();
    let asked = 0;
    const github = { listRepos: async () => { asked++; return { repos: [], truncated: false }; } };
    const m = model(() => decideJson({ intent: "code_task", confidence: 0.9 }));
    const front = createFront({ force: true, store: new MemoryFrontStore(), guard: new Guard(), call: m.call, code: { store, github, oauth: null, oauthWanted: false, brain: null } as never })!;
    const d = await front.decide("fix the cart total in my shop's code", ctx({ xode: true }));
    expect(d.connect).toBe("github");
    expect(asked).toBe(0);
  });

  it("the project tapped after \"which project?\" runs the ask it was about, whole, there", async () => {
    const r = await rig({ answers: [{ intent: "code_task", projects: [] }, { intent: "code_task", projects: [] }] });
    const seen: Array<{ message: string; projectId?: string; route: string }> = [];
    const front = r.front as unknown as { ask: typeof r.front.ask; dispatch: typeof r.front.dispatch };
    front.dispatch = async (decision, message, c) => {
      seen.push({ message, route: decision.route, ...(c.projectId ? { projectId: c.projectId } : {}) });
      return { id: null, result: { artifacts: [], offers: [], notes: [], paise: 0, ms: 0, ...(decision.clarify ? { clarify: decision.clarify } : {}) } };
    };
    const first = await r.front.ask("fix the login bug", ctx());
    expect(first.decision.clarify?.options).toEqual(["storefront", "api-server"]);
    expect(await r.store.listProjects("alice")).toEqual([]);
    await r.front.ask("api-server", ctx());
    const [project] = await r.store.listProjects("alice");
    expect(project?.fullName).toBe("aanya/api-server");
    expect(seen[1]).toMatchObject({ message: "fix the login bug", projectId: project!.id });
    // Asked once: the next message is a new ask.
    await r.front.ask("api-server", ctx());
    expect(seen[2]!.message).toBe("api-server");
  });
});

describe("Talk's button", () => {
  it("opens Xode's connect step, which makes GitHub's link fresh; any other link opens as it did", async () => {
    const { turnActions } = await import("../src/experience/bots/screens/bots/parts.js");
    const ctx = { client: "phone", can: { has: () => true }, live: { bots: [], now: 0 }, user: { id: "alice" } } as never;
    const json = JSON.stringify(turnActions(ctx, { opens: [{ label: "Connect GitHub", url: CONNECT_GITHUB_URL }, { label: "Track", url: "https://example.com/t" }], approvals: [] }));
    expect(json).toContain('"screenId":"bots.code.start"');
    expect(json).toContain('"step":"meet"');
    expect(json).not.toContain(CONNECT_GITHUB_URL);
    expect(json).toContain('"url":"https://example.com/t"');
  });
});
