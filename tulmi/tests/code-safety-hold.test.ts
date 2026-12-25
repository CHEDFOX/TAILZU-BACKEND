/**
 * WHEN THE PULL REQUEST OF A FIX IS READY (src/code/safety/hold.ts): only while every finding ever picked on its branch is closed at the very commit that is its head, and the
 * checks were green for that commit. Looked at at every push and at the end, with something going wrong at every point of a second fix: it is stopped, the money or a reader or
 * the computers give out, the checks turn red, somebody marks it ready or pushes, the server dies.
 *
 * THE TEST HAS ITS OWN PROOF of each part, and takes none of it from the job: what stands in the files, what the runner was given when it said "passed", and what GitHub has.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { resetConfigForTests } from "../src/config.js";
import { holds } from "../src/code/safety/hold.js";
import { DONT_MERGE, READ_FIRST } from "../src/code/safety/words.js";
import type { SafetyFinding } from "../src/code/safety/types.js";
import { reconcile } from "../src/code/safety/view.js";
import { ASKS, done, edit, fixRig, guard, handler, HANDLER, project, statusOf, type FixRig, type FixRigOptions } from "./safety-fix-rig.js";
import { down } from "./safety-rig.js";
import { noNetwork } from "./no-network.js";

noNetwork();
beforeEach(() => { process.env.CODE_TEAM = "false"; resetConfigForTests(); });
afterEach(() => { delete process.env.CODE_TEAM; resetConfigForTests(); });

const spare = (n = 12) => Array.from({ length: n }, () => done("Did it."));
/** Takes the check of the first one away again. */
const undo = () => edit(handler(1), `${ASKS}\n`, "");
const FIXED = (n: number): string => HANDLER(n).replace("  res.json(item);", `${ASKS}\n  res.json(item);`);
const pullOf = (rig: FixRig) => rig.fake.pulls(rig.repo)[0];
const texts = (files: Record<string, string>): string => JSON.stringify(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Everything that passed the checks, by its text: what the branch had when they ran, with what was staged on it. */
function watch(rig: FixRig) {
  const green = new Set<string>();
  const wrong: string[] = [];
  const answer = rig.runner.checkResult;
  const w = { branch: "", red: false, wrong, ready, unseen: () => false };
  rig.runner.checkResult = (kind, run) => {
    const got = w.red && kind === "test" ? { exit: 1, text: "FAIL a" } : answer(kind, run);
    const branch = pullOf(rig)?.head ?? w.branch;
    if (kind === "test" && got.exit === 0 && branch) {
      const files = { ...rig.fake.files(rig.repo, branch) };
      for (const f of run.overlay) { if (f.content === null) delete files[f.path]; else files[f.path] = f.content; }
      green.add(texts(files));
    }
    return got;
  };
  rig.fake.beforeRefUpdate = (_repo, branch) => {
    const pull = pullOf(rig);
    if (pull && branch === pull.head && !pull.draft && !rig.fake.refuseDraft && !w.unseen()) wrong.push("a push to a pull request that is ready");
  };
  /** What is wrong with a pull request that is ready, or "". */
  async function ready(picked: readonly number[]): Promise<string> {
    const pull = pullOf(rig);
    if (!pull || pull.draft) return "";
    const files = rig.fake.files(rig.repo, pull.head);
    const head = rig.fake.head(rig.repo, pull.head);
    const bad = (await rig.findings(rig.runId)).filter((f) => picked.includes(f.no)).flatMap((f) => [
      ...(f.status === "closed" ? [] : [`${f.no} is ${f.status}`]), ...(f.closure?.sha === head ? [] : [`${f.no} was looked at at another commit`]), ...(files[handler(f.no)]?.includes(ASKS) ? [] : [`${f.no} is open in the code`]),
    ]);
    return [...bad, ...(green.has(texts(files)) ? [] : ["the checks did not pass on it"])].join("; ");
  }
  return w;
}

/** Findings that are called closed and whose check does not stand on the branch, or that nobody looked at at its head. `moved`: somebody else pushed, which no job hears of once it is over. */
const lies = (rig: FixRig, list: readonly SafetyFinding[], moved: boolean): number[] => {
  const { head } = pullOf(rig)!;
  const files = rig.fake.files(rig.repo, head);
  const at = rig.fake.head(rig.repo, head);
  return list.filter((f) => f.status === "closed" && !moved && (f.closure?.sha !== at || !files[handler(f.no)]?.includes(ASKS))).map((f) => f.no);
};

/** The page, as it puts a run right whose job is over. */
async function settled(rig: FixRig) {
  const run = (await rig.safety.run(rig.runId))!;
  return reconcile({ store: rig.safety, job: (id) => rig.jobStore.getJobById(id), cancel: async () => undefined, now: Date.now() } as Parameters<typeof reconcile>[0], run);
}

/** A project whose first finding is fixed, with a pull request that is ready for it. */
async function begun(o: FixRigOptions = { findings: [1, 2, 3] }) {
  const rig = await fixRig(o);
  const w = watch(rig);
  // The branch has its name before there is a pull request.
  const cut = rig.d.github.createBranch.bind(rig.d.github);
  rig.d.github.createBranch = async (repo, name, from) => { w.branch = name; return cut(repo, name, from); };
  rig.scripts.set("lead", [guard(1), ...spare(3)]);
  const { branch, pull } = await rig.fix([1]);
  expect(pull!.draft).toBe(false);
  expect(await w.ready([1])).toBe("");
  return { rig, w, branch };
}

// ------------------------------------------------------------ at every point

type Event = "stop" | "ready" | "push" | "money" | "reader" | "runner" | "red" | "crash";
type Turns = () => ReturnType<typeof guard>[];
const WRITES = /^(?:casJob|createJob|addStep|updateStep|patchRun|patchFinding|putFindings)$/;

/** A second fix, with something happening at its nth write. `writes`: how many it made. `said`: what was wrong afterwards. */
async function secondFix(turns: Turns, what: Event | null, at: number, after = false): Promise<{ writes: number; said: string }> {
  const { rig, w, branch } = await begun();
  rig.scripts.set("lead", [...turns(), ...spare()]);
  const { job } = await rig.start([2], { enqueue: false });
  const was = rig.fake.head(rig.repo, branch);
  let n = 0, hit = false, dead = false, looks = 0;
  const later: Array<Promise<unknown>> = [];
  const getPull = rig.d.github.getPull.bind(rig.d.github);
  rig.d.github.getPull = async (...a) => { if (hit) looks += 1; return getPull(...a); };
  const headOf = rig.d.github.branchHead.bind(rig.d.github);
  rig.d.github.branchHead = async (...a) => { if (hit) looks += 1; return headOf(...a); };
  // What a person does after the job had its last look, at its end or in the moment before a push, no job can know.
  w.unseen = () => hit && looks === 0 && (what === "ready" || what === "push");
  const happen = (): void => {
    hit = true;
    if (what === "stop") later.push(rig.orch.stopJob("alice", job.id).catch(() => undefined));
    else if (what === "ready") pullOf(rig)!.draft = false;
    else if (what === "push") rig.fake.push(rig.repo, branch, { [handler(1)]: HANDLER(1) });
    else if (what === "money") rig.reader.paise = 100_000;
    else if (what === "reader") rig.reader.on("recheck", down);
    else if (what === "runner") rig.runner.open = false;
    else if (what === "red") w.red = true;
    else { dead = true; rig.orch.crash(); throw new Error("the power went"); }
  };
  for (const store of [rig.jobStore, rig.safety] as unknown as Array<Record<string, (...a: unknown[]) => Promise<unknown>>>) {
    const names = new Set<string>();
    for (let p: object = store; p && p !== Object.prototype; p = Object.getPrototypeOf(p) as object) for (const k of Object.getOwnPropertyNames(p)) if (WRITES.test(k)) names.add(k);
    for (const k of names) {
      const own = store[k]!.bind(store);
      store[k] = async (...a) => {
        if (dead) throw new Error("the power went");
        n += 1;
        const now = n === at && what !== null && !hit;
        if (now && !after) happen();
        const got = await own(...a);
        if (now && after) happen();
        return got;
      };
    }
  }
  await rig.orch.enqueue(job.id).catch(() => undefined);
  await rig.orch.idle().catch(() => undefined);
  if (dead) { dead = false; rig.fake.clock.t += 10 * 60_000; }
  const over = async () => { const j = await rig.jobNow(job.id); return ["done", "failed", "cancelled"].includes(j.state) || j.state === "waiting_for_you"; };
  if (!(await over())) await rig.finish(job.id, what === "crash" ? rig.orchestrator({ instanceId: "two" }) : rig.orch, 400);
  await Promise.all(later);
  const end = await rig.jobNow(job.id);
  await settled(rig);
  const list = await rig.findings(rig.runId);
  // A job that is stopped before its first step has touched nothing: what is ready is what was.
  const last = w.unseen() || (looks === 0 && what === "stop" && rig.fake.head(rig.repo, branch) === was);
  const parked = end.state === "waiting_for_you";
  const bad = [
    ...w.wrong, last ? "" : await w.ready([1, 2]),
    ...(parked ? [] : lies(rig, list, what === "push").map((no) => `${no} is called closed`)), !parked && list.some((f) => f.status === "fixing") ? "a finding is still being fixed" : "",
  ].filter(Boolean).join("; ");
  return { writes: n, said: bad && `${what} at ${at}${after ? " (after)" : ""}: ${bad} [${end.state} ${statusOf(list)}]` };
}

/** Each event at points of its own, a few writes apart; HOLD_ALL=1 goes through every one of them, before and after the write. */
const ALL = !!process.env.HOLD_ALL;
const STEP = ALL ? 1 : 7;

describe("a second fix, with something happening at every point of it", () => {
  const events: Event[] = ["stop", "ready", "push", "money", "reader", "runner", "red", "crash"];
  const kinds: Array<[string, Turns]> = [["does what it should", () => [guard(2)]], ["takes away what the first one did", () => [guard(2), undo()]]];
  it.each(kinds.flatMap(([name, turns], k) => events.map((what, i): [Event, string, Turns, number] => [what, name, turns, 1 + ((i * 2 + k * 3) % STEP)])))("%s: a fix that %s", async (what, _name, turns, from) => {
    const plain = await secondFix(turns, null, 0);
    expect(plain.said).toBe("");
    const said: string[] = [];
    // The first write is the one that takes the job up: with that one gone there is no job.
    for (let at = Math.max(2, from); at <= plain.writes; at += STEP) {
      for (const after of ALL ? [false, true] : [at % 2 === 0]) { const got = await secondFix(turns, what, at, after); if (got.said) said.push(got.said); }
    }
    expect(said).toEqual([]);
  }, 300_000);
});

// ------------------------------------------------------------ one by one

describe("a pull request that an earlier fix made ready", () => {
  it("is a draft from the first thing the next fix does, and ready again when all of it holds", async () => {
    const { rig, w } = await begun();
    const seen: boolean[] = [];
    rig.scripts.set("lead", [() => { seen.push(pullOf(rig)!.draft); return guard(2); }, ...spare(3)]);
    const two = await rig.fix([2]);
    expect(seen).toEqual([true]);
    expect([two.pull!.draft, statusOf(two.findings), await w.ready([1, 2])]).toEqual([false, "1:closed 2:closed 3:open", ""]);
    expect(two.findings[0]!.closure!.sha).toBe(rig.fake.head(rig.repo, two.pull!.head));
    expect(two.s.report!.text).toContain(READ_FIRST);
    expect(two.s.report!.text).not.toContain("when you are happy");
    expect(two.pull!.body).toContain(READ_FIRST);
  });

  it("stays a draft while an earlier pick is open, and the report names it", async () => {
    const { rig, w } = await begun();
    rig.scripts.set("lead", [edit(handler(2), "  res.json(item);", "  if (item.id) res.json(item);"), ...spare()]);
    expect(statusOf((await rig.fix([2])).findings)).toBe("1:closed 2:still_open 3:open");
    rig.scripts.set("lead", [guard(3), ...spare(3)]);
    const three = await rig.fix([3]);
    expect([three.pull!.draft, statusOf(three.findings)]).toEqual([true, "1:closed 2:still_open 3:closed"]);
    expect(three.s.report!.text).toMatch(/Looks closed: 3\. Still open: 2 \(/);
    expect(three.s.report!.text).toContain("Don't merge the pull request yet");
    // And when that one is done too, all three were looked at at the head, and it is ready.
    rig.scripts.set("lead", [edit(handler(2), "  if (item.id) res.json(item);", `${ASKS}\n  res.json(item);`), ...spare(3)]);
    const four = await rig.fix([2]);
    expect([four.pull!.draft, statusOf(four.findings), await w.ready([1, 2, 3])]).toEqual([false, "1:closed 2:closed 3:closed", ""]);
  });

  it("is a draft when the checks could not run, and the report says so", async () => {
    const { rig } = await begun();
    rig.runner.open = false;
    rig.scripts.set("lead", [guard(2), ...spare(3)]);
    const { pull, s } = await rig.fix([2]);
    expect([pull!.draft, s.pr!.ready]).toEqual([true, false]);
    expect(s.report!.text).toContain("did not run on it, so the pull request is a draft again");
  });

  it("is a draft when the next fix has nothing to commit", async () => {
    const { rig } = await begun();
    rig.scripts.set("lead", spare(4));
    const { pull, findings, s } = await rig.fix([2]);
    expect([pull!.draft, statusOf(findings), s.commits]).toEqual([true, "1:closed 2:still_open 3:open", []]);
  });

  it("is a draft when a check in a file far from the finding is taken out", async () => {
    const files = { ...project(2), "src/access.ts": "export const a = 1;\n" };
    const rig = await fixRig({ files, findings: [1, 2] });
    rig.scripts.set("lead", [guard(1), ...spare(4)]);
    const one = await rig.fix([1]);
    expect([one.findings[0]!.status, one.pull!.draft]).toEqual(["closed", false]);
    // Whether it holds is asked again whichever file the next fix changes: here one that has nothing to do with it.
    const asked = rig.reader.of("recheck").length;
    rig.scripts.set("lead", [edit("src/access.ts", "export const a = 1;", "export const a = 2;"), guard(2), ...spare()]);
    rig.reader.on("recheck", (c) => (c.user.includes('place: "src/m1/') ? { verdict: "open", why: "It can be got round now." } : { verdict: "unsure", why: "x" }));
    const two = await rig.fix([2]);
    expect(rig.reader.of("recheck").slice(asked).some((c) => c.user.includes('place: "src/m1/'))).toBe(true);
    expect([two.findings[0]!.status, two.pull!.draft]).toEqual(["still_open", true]);
  });

  it("is ready again without any work when what was picked holds already", async () => {
    const { rig, w, branch } = await begun();
    rig.scripts.set("lead", spare(4));
    await rig.fix([2]);
    expect(pullOf(rig)!.draft).toBe(true);
    rig.fake.push(rig.repo, branch, { [handler(2)]: FIXED(2) });
    const turns = rig.seen.length;
    const two = await rig.fix([2]);
    expect(statusOf(two.findings)).toBe("1:closed 2:closed 3:open");
    expect([rig.seen.length, two.s.commits, two.pull!.draft, await w.ready([1, 2])]).toEqual([turns, [], false, ""]);
  });

  it("is looked at again when somebody pushes just as it is marked ready, and not for ever", async () => {
    const { rig, branch } = await begun();
    rig.scripts.set("lead", [guard(2), ...spare()]);
    const mark = rig.d.github.markReady.bind(rig.d.github);
    let n = 0;
    rig.d.github.markReady = async (...a) => { await mark(...a); n += 1; rig.fake.push(rig.repo, branch, { "docs/a.md": `${n}\n` }); };
    const { pull, job } = await rig.fix([2]);
    expect([job.state, pull!.draft, n]).toEqual(["done", true, 2]);
  });

  it("is a draft at the push when somebody marks it ready while the job writes down what has to be looked at again", async () => {
    const { rig, w } = await begun();
    rig.scripts.set("lead", [guard(2), ...spare(3)]);
    const patch = rig.safety.patchFinding.bind(rig.safety);
    let n = 0;
    rig.safety.patchFinding = async (id, no, p, o) => { if (no === 1 && p.status === "fixing") { n += 1; pullOf(rig)!.draft = false; } return patch(id, no, p, o); };
    const { pull } = await rig.fix([2]);
    expect([n, w.wrong, pull!.draft, await w.ready([1, 2])]).toEqual([1, [], false, ""]);
  });

  it("is not to be merged when GitHub will not make it a draft, and the report and the page say so", async () => {
    const { rig } = await begun();
    rig.fake.refuseDraft = true;
    rig.scripts.set("lead", [guard(2), undo(), ...spare()]);
    const two = await rig.fix([2]);
    expect([two.pull!.draft, two.s.pr!.ready, two.run.cursor.fix!.stuck]).toEqual([false, true, true]);
    expect(two.s.report!.text).toContain(DONT_MERGE);
  });

  it("is not to be merged either when that fix is stopped, until all of it holds", async () => {
    const { rig } = await begun();
    rig.fake.refuseDraft = true;
    let id = "";
    let stopped: Promise<unknown> | undefined;
    rig.scripts.set("lead", [() => { stopped = rig.orch.stopJob("alice", id); return guard(2); }]);
    const { job } = await rig.start([2], { enqueue: false });
    id = job.id;
    await rig.orch.enqueue(id);
    await rig.finish(id);
    await stopped;
    expect(await settled(rig)).toMatchObject({ status: "checked", cursor: { fix: { stuck: true } } });
    rig.scripts.set("lead", [guard(2), ...spare(3)]);
    const again = await rig.fix([2]);
    expect([statusOf(again.findings), again.run.cursor.fix!.stuck]).toEqual(["1:closed 2:closed 3:open", undefined]);
    expect(again.s.report!.text).not.toContain(DONT_MERGE);
  });
});

it("a job that is not the fixing of a check has nothing to do with any of it", () => {
  for (const s of [null, undefined, {}, { safety: { v: 1 as const, kind: "audit" as const, runId: "x" } }, { safety: { v: 1 as const, kind: "part" as const, runId: "x" } }]) expect(holds(s)).toBe(false);
});
