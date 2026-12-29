/**
 * A WHOLE SAFETY CHECK (/safety), IN WORKERD: tulmi's own rig for it (tulmi/tests/safety-rig.ts: a small shop with planted flaws on a fake GitHub, readers that answer from what
 * they are shown) driven by the real orchestrator's `advance`, one advance at a time, inside the Workers runtime. If the shared code cannot run here (the rules, the
 * masking, the archive, the hashes, the old commits, the packages) this is where it fails.
 */
import { describe, expect, it } from "vitest";

process.env.RUNTIME = "worker";
process.env.OPENROUTER_API_KEY = "test-key";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";
process.env.CONNECTOR_TOKEN_KEY = btoa("0123456789abcdef0123456789abcdef");

const { flawPlaces, placeOfFinding, safetyRig } = await import("../../tulmi/tests/safety-rig.js");
const { openCells } = await import("../../tulmi/src/code/safety/ledger.js");

describe("a safety check, advance by advance, in the Workers runtime", () => {
  it("reads the shop, finds what is planted, leaves nothing open, and changes nothing", async () => {
    const rig = await safetyRig();
    const w = rig.worker();
    const { run, job } = await rig.begin({ by: w });
    let advances = 0;
    const over = await rig.advance(job.id, w, () => { advances += 1; });
    expect(over.state).toBe("done");
    // One step of the Workflow is one advance, and a check is many small ones.
    expect(advances).toBeGreaterThan(3);
    const now = (await rig.safety.run(run.id))!;
    expect(now).toMatchObject({ status: "ready", partial: false });
    expect(openCells(await rig.safety.files(run.id))).toBe(0);
    expect((await rig.findings(run.id)).filter((f) => f.status === "open" && f.who === "xode").map(placeOfFinding).sort()).toEqual(flawPlaces());
    expect(rig.fake.branches(rig.repo)).toEqual(["main"]);
    expect(rig.fake.commitCount(rig.repo)).toBe(1);
    expect(rig.runner.runs).toEqual([]);
  });

  it("an advance that is cut off is made up for by the next one", async () => {
    const rig = await safetyRig();
    const w = rig.worker();
    const { run, job } = await rig.begin({ by: w });
    let cut = false;
    rig.reader.before = (c) => { if (c.what === "hunt" && !cut) { cut = true; w.crash(); } };
    for (let i = 0; i < 100 && !cut; i += 1) await w.advance(job.id, { holder: `wf-${i}` }).catch(() => undefined);
    expect(cut).toBe(true);
    rig.fake.clock.t += 10 * 60_000;
    expect((await rig.advance(job.id, rig.orchestrator({ instanceId: "next", passive: true }))).state).toBe("done");
    expect((await rig.findings(run.id)).filter((f) => f.status === "open" && f.who === "xode").map(placeOfFinding).sort()).toEqual(flawPlaces());
  });
});
