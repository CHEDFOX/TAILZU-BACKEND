/**
 * A SAFETY CHECK THAT IS BROKEN OFF, AND ONE THAT IS TAKEN UP AGAIN (src/code/safety/audit.ts): the power goes at every single save, the claim is lost, the person stops it,
 * the money is gone and they say "Read the rest", they set something aside and look again later.
 *
 * What it must come to each time is what it would have come to undisturbed; what was closed is not asked of a model twice; and whoever lost the job writes nothing.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});
import { cellOf, FILE_CLASSES, openCells } from "../src/code/safety/ledger.js";
import { MemorySafetyStore, type SafetyStore } from "../src/code/safety/store.js";
import type { SafetyFinding } from "../src/code/safety/types.js";
import { noNetwork } from "./no-network.js";
import { down, flawPlaces, lineOf, placeOfFinding, safetyRig, SHOP, type SafetyRig } from "./safety-rig.js";

noNetwork();
afterEach(() => { vi.restoreAllMocks(); });

const WRITES = new Set<string>(["patchRun", "putFiles", "putFindings", "patchFinding"]);
interface Watched { store: SafetyStore; writes: string[]; after: (n: number) => void }
/** The table for the checks, with a hand on it: `after` is called when a write is done, with how many there were. */
function watched(now: () => number): Watched {
  const real = new MemorySafetyStore(now);
  const w: Watched = { writes: [], after: () => undefined, store: real };
  w.store = new Proxy(real, {
    get(t, key) {
      const own = (t as any)[key];
      if (typeof own !== "function") return own;
      if (!WRITES.has(String(key))) return own.bind(t);
      return async (...a: unknown[]) => { const out = await own.apply(t, a); w.writes.push(String(key)); w.after(w.writes.length); return out; };
    },
  }) as unknown as SafetyStore;
  return w;
}
async function watchedRig(files?: Record<string, string>): Promise<{ rig: SafetyRig; w: Watched }> {
  let w!: Watched;
  const rig = await safetyRig({ store: (now) => (w = watched(now)).store, ...(files ? { files } : {}) });
  return { rig, w };
}

/** What a check says, without what tells only how it got there: which reader was asked how often. */
async function said(rig: SafetyRig, id: string) {
  const run = (await rig.safety.run(id))!;
  const files = await rig.safety.files(id);
  return {
    status: run.status, partial: run.partial, counts: run.counts, gaps: run.gaps, whole: run.whole,
    cells: files.map((f) => `${f.path} ${f.heat} ${FILE_CLASSES.map((c) => { const x = cellOf(f, c); return `${x.state}${x.why ? `:${x.why}` : ""}`; }).join(" ")}`),
    leads: files.flatMap((f) => f.leads.map((l) => `${f.path} ${l.id} ${l.ruling ?? "-"}`)),
    findings: (await rig.findings(id)).map((f) => `${placeOfFinding(f)} ${f.status} ${f.severity} ${f.confidence} ${f.by} ${f.also.join()} ${f.why}`).sort(),
  };
}
const open = (list: readonly SafetyFinding[]) => list.filter((f) => f.status === "open" && f.who === "xode");
/** Questions put about files of which nothing was open: what they were about. Empty is right. */
function askedAgain(rig: SafetyRig, runId: () => string): string[] {
  const out: string[] = [];
  const before = rig.reader.before;
  rig.reader.before = async (c) => {
    await before(c);
    if (c.what !== "hunt") return;
    const rows = new Map((await rig.safety.files(runId())).map((f) => [f.path, f]));
    const asked = /the classes to rule on:\n<data>\n([\s\S]*?)\n<\/data>/.exec(c.user)![1]!.split("\n").map((l) => l.split(":")[0]!);
    const real = c.files.filter((f) => rows.has(f.path));
    const due = real.filter((f) => asked.some((cls) => cellOf(rows.get(f.path)!, cls as never).state === "open"));
    if (!due.length) out.push(real.map((f) => f.path).join(","));
  };
  return out;
}

describe("killed", () => {
  it("after any save: the next server comes to the same result, and asks nothing again that was closed", async () => {
    const plain = await watchedRig();
    const first = await plain.rig.begin();
    const start = plain.w.writes.length;
    await plain.rig.finish(first.job.id);
    const want = await said(plain.rig, first.run.id);
    const total = plain.w.writes.length - start;
    const calls = (rig: SafetyRig, what: "threat" | "hunt" | "chain" | "refute"): number => rig.reader.of(what).length;
    expect(total).toBeGreaterThan(20);

    for (let at = 1; at <= total; at += 1) {
      const { rig, w } = await watchedRig();
      const { run, job } = await rig.begin();
      const twice = askedAgain(rig, () => run.id);
      const from = w.writes.length;
      let late = 0;
      let dead = false;
      w.after = (n) => {
        if (dead) late += 1;
        else if (n === from + at) { dead = true; rig.orch.crash(); throw new Error("the power went"); }
      };
      for (let i = 0; i < 100 && !dead; i += 1) { await rig.orch.tick(); await rig.orch.idle(); rig.fake.clock.t += 5_000; }
      expect(dead, `save ${at} of ${total} was reached`).toBe(true);
      expect(late, `writes after the end at save ${at}`).toBe(0);
      w.after = () => undefined;
      rig.fake.clock.t += 10 * 60_000;
      expect((await rig.finish(job.id, rig.orchestrator({ instanceId: "two" }))).state, `save ${at}`).toBe("done");
      expect(await said(rig, run.id), `save ${at} of ${total}`).toEqual(want);
      expect(twice, `save ${at}`).toEqual([]);
      // No more than the wave that was under way is paid for twice: four packs, or four findings with up to two judges each.
      for (const [what, wave] of [["threat", 1], ["hunt", 4], ["chain", 1], ["refute", 8]] as const) expect(calls(rig, what), `${what} at save ${at}`).toBeLessThanOrEqual(calls(plain.rig, what) + wave);
    }
  }, 300_000);

  it("and the same on the Worker, where a step that failed is run again", async () => {
    const plain = await watchedRig();
    const w0 = plain.rig.worker();
    const first = await plain.rig.begin({ by: w0 });
    const start = plain.w.writes.length;
    await plain.rig.advance(first.job.id, w0);
    const want = await said(plain.rig, first.run.id);
    const total = plain.w.writes.length - start;
    for (let at = 1; at <= total; at += 1) {
      const { rig, w } = await watchedRig();
      const one = rig.worker();
      const { run, job } = await rig.begin({ by: one });
      const from = w.writes.length;
      let dead = false;
      w.after = (n) => { if (!dead && n === from + at) { dead = true; one.crash(); throw new Error("the step was cut off"); } };
      for (let i = 0; i < 100 && !dead; i += 1) await one.advance(job.id, { holder: `first-${i}` }).catch(() => undefined);
      expect(dead, `save ${at} of ${total} was reached`).toBe(true);
      w.after = () => undefined;
      rig.fake.clock.t += 10 * 60_000;
      expect((await rig.advance(job.id, rig.orchestrator({ instanceId: "three", passive: true }))).state, `save ${at}`).toBe("done");
      expect(await said(rig, run.id), `save ${at} of ${total}`).toEqual(want);
    }
  }, 300_000);
});

describe("the job is no longer ours", () => {
  it("a claim lost while models answer: nothing is written after it, and whoever takes it up next finishes", async () => {
    const { rig, w } = await watchedRig();
    const { run, job } = await rig.begin();
    let lost = -1;
    rig.reader.before = async (c) => {
      if (c.what !== "hunt" || lost >= 0) return;
      lost = w.writes.length;
      const now = await rig.jobNow(job.id);
      await rig.jobStore.casJob(job.id, { agentEpoch: now.agentEpoch }, { agentHolder: "someone-else", agentEpoch: now.agentEpoch + 1, agentExpiresAt: rig.now() + 60_000 });
    };
    await rig.orch.tick();
    await rig.orch.idle();
    expect(lost).toBeGreaterThan(0);
    expect(w.writes.length).toBe(lost);
    expect((await rig.safety.run(run.id))!.status).toBe("auditing");
    rig.fake.clock.t += 10 * 60_000;
    expect((await rig.finish(job.id)).state).toBe("done");
    expect(open(await rig.findings(run.id)).map(placeOfFinding).sort()).toEqual(flawPlaces());
  });

  it("stopped by the person in the middle: it ends, what was found stays, nothing is written after, and it can be carried on", async () => {
    const { rig, w } = await watchedRig();
    const { run, job } = await rig.begin();
    let at = -1;
    rig.reader.before = async (c) => {
      if (c.what !== "chain" || at >= 0) return;
      at = w.writes.length;
      await rig.jobs.cancelJob(job.id);
    };
    await rig.orch.tick();
    await rig.orch.idle();
    expect((await rig.jobNow(job.id)).state).toBe("cancelled");
    expect(w.writes.length).toBe(at);
    expect((await rig.findings(run.id)).length).toBeGreaterThan(8);
    // What the page does when it sees that the job is over.
    const live = (await rig.safety.run(run.id))!;
    expect(await rig.safety.patchRun(run.id, { status: "stopped", reason: "Stopped." }, { if: ["auditing"], version: live.version })).not.toBeNull();
    const before = rig.reader.of("hunt").length;
    const next = await rig.carryOn(run.id);
    expect((await rig.finish(next.id)).state).toBe("done");
    expect(rig.reader.of("hunt").length).toBe(before);
    expect(open(await rig.findings(run.id)).map(placeOfFinding).sort()).toEqual(flawPlaces());
  });

  it("a run that was given to another job ends the old one at once, and it is not taken up again", async () => {
    const { rig, w } = await watchedRig();
    const { run, job } = await rig.begin({ enqueue: false });
    const live = (await rig.safety.run(run.id))!;
    await rig.safety.patchRun(run.id, { auditJobId: "00000000-0000-4000-8000-0000000000aa" }, { if: ["auditing"], version: live.version });
    const writes = w.writes.length;
    await rig.orch.enqueue(job.id);
    const over = await rig.finish(job.id);
    expect(over.state).toBe("failed");
    expect(over.reason).toContain("replaced or stopped");
    const epoch = over.agentEpoch;
    rig.fake.clock.t += 10 * 60_000;
    await rig.orch.tick();
    await rig.orch.idle();
    expect((await rig.jobNow(job.id)).agentEpoch).toBe(epoch);
    expect(epoch).toBeLessThanOrEqual(2);
    expect(w.writes.length).toBe(writes);
    expect(rig.reader.calls).toHaveLength(0);
  });

  it("and so does one whose run is given away while it reads", async () => {
    const { rig } = await watchedRig();
    const { run, job } = await rig.begin();
    let given = false;
    rig.reader.before = async (c) => {
      if (c.what !== "hunt" || given) return;
      given = true;
      const now = (await rig.safety.run(run.id))!;
      await rig.safety.patchRun(run.id, { auditJobId: "00000000-0000-4000-8000-0000000000aa", version: now.version + 1 }, { if: ["auditing"], version: now.version });
    };
    const over = await rig.finish(job.id);
    expect(over.state).toBe("failed");
    expect(over.reason).toContain("replaced or stopped");
    expect((await rig.safety.run(run.id))!.status).toBe("auditing");
  });
});

describe("Read the rest", () => {
  it("after the money ran out: only what is open is asked, and it ends where a check with enough money would have", async () => {
    const plain = await watchedRig();
    const all = await plain.rig.begin();
    await plain.rig.finish(all.job.id);
    const want = await said(plain.rig, all.run.id);

    const { rig } = await watchedRig();
    rig.reader.paise = 650;
    const { run, job } = await rig.begin({ budgetPaise: 5_000 });
    await rig.finish(job.id);
    const half = (await rig.safety.run(run.id))!;
    expect(half).toMatchObject({ status: "ready", partial: true });
    const closed = structuredClone(await rig.safety.files(run.id));
    expect(closed.some((f) => Object.values(f.lens).some((m) => m!.done.length))).toBe(true);
    const had = (await rig.findings(run.id)).map((f) => [f.no, placeOfFinding(f)]);

    rig.reader.paise = 10;
    const twice = askedAgain(rig, () => run.id);
    // The branch goes on, and the check does not: it is about the commit it began with.
    rig.fake.push(rig.repo, "main", { "src/new.ts": "export const later = 1;\n" });
    const next = await rig.carryOn(run.id);
    expect((await rig.finish(next.id)).state).toBe("done");
    expect(twice).toEqual([]);
    expect((await rig.safety.run(run.id))!.sha).toBe(half.sha);
    const after = await rig.findings(run.id);
    expect(had.map(([no]) => { const f = after.find((x) => x.no === no)!; return [f.no, placeOfFinding(f)]; })).toEqual(had);
    const rows = new Map((await rig.safety.files(run.id)).map((f) => [f.path, f]));
    for (const f of closed) for (const [lens, m] of Object.entries(f.lens)) for (const window of m!.done) expect((rows.get(f.path)!.lens as any)[lens].done, `${f.path} ${lens}`).toContain(window);
    expect(await said(rig, run.id)).toEqual(want);
  });

  it("after the models were down: everything is still to be read, and is", async () => {
    const { rig } = await watchedRig();
    rig.reader.on("hunt", down);
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    expect((await rig.safety.run(run.id))!.gaps.some((g) => g.code === "model_down")).toBe(true);
    rig.reader.on("hunt", undefined);
    const next = await rig.carryOn(run.id);
    await rig.finish(next.id);
    const now = (await rig.safety.run(run.id))!;
    expect(now.partial).toBe(false);
    expect(now.gaps.some((g) => g.code === "model_down" || g.code === "not_reached")).toBe(false);
    expect(open(await rig.findings(run.id)).map(placeOfFinding).sort()).toEqual(flawPlaces());
  });

  it("when the rows are gone, 30 days on, the list is made again and nothing is taken for read", async () => {
    const { files, putFiles } = MemorySafetyStore.prototype;
    let gone = false;
    // The table as it is after the rows were cleared away: none, until new ones are written.
    vi.spyOn(MemorySafetyStore.prototype, "files").mockImplementation(async function (this: MemorySafetyStore, id) { return gone ? [] : files.call(this, id); });
    vi.spyOn(MemorySafetyStore.prototype, "putFiles").mockImplementation(async function (this: MemorySafetyStore, id, list) { gone = false; return putFiles.call(this, id, list); });
    const { rig } = await watchedRig();
    rig.reader.on("hunt", down);
    const { run, job } = await rig.begin();
    await rig.finish(job.id);
    rig.reader.on("hunt", undefined);
    gone = true;
    // A fix was made meanwhile, and GitHub would not make its pull request a draft: what its branch answers for is no part of the list of files.
    const fix = { branch: "tailzu/project-upkeep-1a2b", picks: "1", stuck: true as const };
    const had = (await rig.safety.run(run.id))!;
    await rig.safety.patchRun(run.id, { cursor: { ...had.cursor, fix } });
    const next = await rig.carryOn(run.id);
    expect((await rig.finish(next.id)).state).toBe("done");
    const now = (await rig.safety.run(run.id))!;
    expect(now.cursor.fix).toEqual(fix);
    expect(now).toMatchObject({ status: "ready", partial: false });
    expect(openCells(await rig.safety.files(run.id))).toBe(0);
    expect(open(await rig.findings(run.id)).map(placeOfFinding).sort()).toEqual(flawPlaces());
  });
});

describe("what the person set aside", () => {
  /** A check, some findings set aside in it, the repo changed, and a check after that. */
  async function twice(places: string[], change: Record<string, string>) {
    const { rig } = await watchedRig();
    const first = await rig.begin();
    await rig.finish(first.job.id);
    let n = 0;
    for (const f of await rig.findings(first.run.id)) if (places.includes(placeOfFinding(f)) && f.who === "xode") { n += 1; await rig.safety.patchFinding(first.run.id, f.no, { status: "dismissed", why: "Fine as it is." }, { if: ["open"] }); }
    expect(n).toBe(places.length);
    if (Object.keys(change).length) rig.fake.push(rig.repo, "main", { ...change });
    rig.fake.clock.t += 60_000;
    const second = await rig.begin();
    await rig.finish(second.job.id);
    const now = await rig.findings(second.run.id);
    return (place: string): Pick<SafetyFinding, "status" | "why"> => { const f = now.find((x) => placeOfFinding(x) === place && x.who === "xode")!; return { status: f.status, why: f.why }; };
  }
  const place = (cls: string): string => flawPlaces().find((p) => p.startsWith(`${cls} `))!;
  const AGAIN = "You set this aside in an earlier check. Things around it have changed since.";

  it("stays aside while nothing it rested on changed", async () => {
    const at = await twice([place("in.sql"), place("auth.object")], { "src/total.ts": `${SHOP["src/total.ts"]}\nexport const none = 0;\n` });
    expect(at(place("in.sql"))).toEqual({ status: "dismissed", why: "Fine as it is." });
    expect(at(place("auth.object"))).toEqual({ status: "dismissed", why: "Fine as it is." });
    expect(at(place("in.command")).status).toBe("open");
  });

  it("is open again when its own lines changed", async () => {
    const path = "src/routes/search.ts";
    const at = await twice([place("in.sql")], { [path]: SHOP[path]!.replace("limit 50", "limit 80") });
    expect(at(place("in.sql")).status).toBe("open");
    expect(at(place("in.sql")).why).toContain(AGAIN);
  });

  it("is open again when a file on its trail changed", async () => {
    const chain = place("chain.cross");
    const other = "src/routes/invites.ts";
    const at = await twice([chain], { [other]: `${SHOP[other]}\n// moved\n` });
    expect(at(chain).status).toBe("open");
    expect(at(chain).why).toContain(AGAIN);
  });

  it("a key that works never stays aside", async () => {
    const at = await twice([place("secret.code")], {});
    expect(at(place("secret.code")).status).toBe("open");
    expect(at(place("secret.code")).why).toContain("It looks like a key that works");
  });

  it("a password in the code is open again when anything in its file changed", async () => {
    const word = ["plum", "Tr4ctor", "88x"].join("-");
    const path = "src/legacyDb.ts";
    const text = `import { connect } from "./db";\n\nconst password = "${word}";\nexport const old = connect("db.internal", password);\n`;
    for (const [change, status] of [[{}, "dismissed"], [{ [path]: `${text}export const more = 1;\n` }, "open"]] as const) {
      const { rig } = await watchedRig({ ...SHOP, [path]: text });
      const first = await rig.begin();
      await rig.finish(first.job.id);
      const was = (await rig.findings(first.run.id)).find((f) => f.path === path && f.line === lineOf(text, "const password"))!;
      expect(was.gain).not.toBe("everything");
      await rig.safety.patchFinding(first.run.id, was.no, { status: "dismissed", why: "An old one." }, { if: ["open"] });
      if (Object.keys(change).length) rig.fake.push(rig.repo, "main", { ...change });
      const second = await rig.begin();
      await rig.finish(second.job.id);
      expect((await rig.findings(second.run.id)).find((f) => f.fp === was.fp)!.status).toBe(status);
    }
  });
});
