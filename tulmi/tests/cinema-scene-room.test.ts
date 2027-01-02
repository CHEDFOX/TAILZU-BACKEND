/**
 * WHAT KEPT EVERY 3D CREATION AT "Couldn't finish building it", each of which did it alone:
 *
 *   - CINEMA_WORK named a place the server's container may not make: the first render threw, and never gave its lane back, so every one
 *     after it waited until a restart called them all failed (src/cinema/scene/blender.ts)
 *   - a model's answer cut off at its limit was asked for again at the same limit, and then the gateway refused the next try, because its
 *     worst case no longer fitted the creation's 400 paise (src/cinema/scene/room.ts; the real gateway here, only the models made up)
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { Object.assign(process.env, { NODE_ENV: "test", OPENROUTER_API_KEY: "k", GROQ_API_KEY: "k", DEV_SKIP_AUTH: "true" }); });

const { make } = await import("../src/cinema/scene/make.js");
const { ROOM, THINKING, roomy } = await import("../src/cinema/scene/room.js");
const { blenderRunner, pythonError } = await import("../src/cinema/scene/blender.js");
const { DEFAULT_TIERS } = await import("../src/code/brain/tiers.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
import type { ModelCtx } from "../src/code/work/model.js";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const SCENE = JSON.stringify({
  look: { mood: "studio" }, camera: { at: [1, -1, 1], to: [0, 0, 0], lens: 70 }, materials: { clay: { colour: "#aa3311" } },
  objects: Array.from({ length: 60 }, (_, i) => ({ id: `part-${i}`, shape: "cube", at: [i / 10, 0, 0.1], size: 0.05, material: "clay" })),
});
type Say = { text: string; finish: "stop" | "length"; out: number };
const WHOLE: Say = { text: SCENE, finish: "stop", out: 4_000 };

/** A build with the real gateway: `scene` answers the scene's calls, by model and by how often that model was asked. */
async function build(scene: (model: string, nth: number, max: number) => Say) {
  const asked: { model: string; max: number }[] = [];
  const create = async (b: { model: string; max_tokens: number; messages: { content: unknown }[] }) => {
    const isScene = JSON.stringify(b.messages[0]!.content).includes("You build 3D scenes");
    if (isScene) asked.push({ model: b.model, max: b.max_tokens });
    const a: Say = isScene ? scene(b.model, asked.filter((x) => x.model === b.model).length, b.max_tokens) : { text: '{"ok":true,"weight":"simple"}', finish: "stop", out: 60 };
    return { model: b.model, choices: [{ message: { content: a.text }, finish_reason: a.finish }], usage: { prompt_tokens: 2_600, completion_tokens: a.out, cost: (2_600 * 0.13 + a.out * 0.59) / 1e6 } };
  };
  const quiet = { info: () => undefined, warn: () => undefined };
  const made = await make(
    { userId: "00000000-0000-4000-8000-00000000aaaa", budget: { maxPaise: 400 }, gateway: { client: { chat: { completions: { create } } }, log: quiet, ledger: null, breakers: null, sleep: async () => undefined } } as unknown as ModelCtx,
    { ask: "a clay mug on a wooden table ".repeat(40), creation: "mug", capPaise: 400, render: async () => ({ ok: true, shots: [{ frame: 1, bytes: PNG, mime: "image/png" }], ms: 1, log: "" }), store: new MemoryBlobStore() },
  );
  return { made, asked };
}

describe("a build's call", () => {
  it("has room for the thinking that comes before the answer", async () => {
    // Six thousand tokens of thinking and four of scene: cut off at the old limit of 7,000.
    const { made, asked } = await build((_m, _n, max) => (max >= 10_000 ? { ...WHOLE, out: 10_000 } : { text: SCENE.slice(0, 2_000), finish: "length", out: max }));
    expect([made.ok, made.why]).toEqual([true, "done"]);
    expect(asked).toEqual([{ model: DEFAULT_TIERS.code.models[0], max: ROOM.scene.maxTokens }]);
  });

  it("goes on to the next model when one is cut off twice, at the creation's ordinary cap", async () => {
    const [first, second] = DEFAULT_TIERS.code.models;
    const { made, asked } = await build((model, _n, max) => (model === first ? { text: SCENE.slice(0, 2_000), finish: "length", out: max } : WHOLE));
    expect([made.ok, made.why]).toEqual([true, "done"]);
    expect(asked.map((a) => a.model)).toEqual([first, first, second]);
  });

  it("asks every model there is before it gives up, and then says it was the models", async () => {
    const { made, asked } = await build((_m, _n, max) => ({ text: SCENE.slice(0, 2_000), finish: "length", out: max }));
    expect([made.ok, made.why]).toEqual([false, "model"]);
    expect([...new Set(asked.map((a) => a.model))]).toEqual(DEFAULT_TIERS.code.models);
  });

  it("is held to its own worst case, never to less than the caller's hold, and a job's money is left as it is", () => {
    const o = { role: "cinema_scene", user: "a mug", maxTokens: ROOM.scene.maxTokens } as const;
    const held = (budget: unknown) => (roomy({ userId: "u", budget } as ModelCtx, o).budget as { maxPaise: number }).maxPaise;
    expect(held({ maxPaise: 400 })).toBeGreaterThan(2 * 700);
    expect(held({ maxPaise: 1e6 })).toBe(1e6);
    expect(roomy({ userId: "u", budget: "job" } as ModelCtx, o).budget).toBe("job");
    for (const r of Object.values(ROOM)) expect(r.maxTokens).toBeGreaterThan(THINKING);
  });
});

describe("a render's folder, and why one failed", () => {
  const dir = mkdtempSync(join(tmpdir(), "scene-room-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const run = (body: string, timeoutMs = 20_000) => {
    const bin = join(dir, `b${Math.random().toString(36).slice(2)}`);
    writeFileSync(bin, `#!/bin/sh\n${body}\n`);
    chmodSync(bin, 0o755);
    return blenderRunner({ bin, workDir: dir })({ script: "", move: false, timeoutMs });
  };

  it("is somewhere else when the place it is told is closed to us, said once, and the next render has its turn", async () => {
    // A file stands where the folder should be: closed to everyone, root too (in the server's image it is a folder that may not be made).
    const shut = join(dir, "a-file"), lines: string[] = [];
    writeFileSync(shut, "");
    const bin = join(dir, "draws");
    writeFileSync(bin, '#!/bin/sh\nprintf png > "$CINEMA_OUT/f_0001.png"\n');
    chmodSync(bin, 0o755);
    const render = blenderRunner({ bin, workDir: join(shut, "cinema"), log: (l) => lines.push(l) });
    for (const _ of [1, 2]) expect(await render({ script: "", move: false, timeoutMs: 5_000 })).toMatchObject({ ok: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/CINEMA_WORK .* cannot be used/);
  });

  it("is the script's own last word, without a path of this machine", async () => {
    expect(await run(`echo "Traceback (most recent call last):"; echo "KeyError: 'Base Color'"; exit 9`)).toMatchObject({ ok: false, error: "it stopped with code 9: KeyError: 'Base Color'" });
    expect(await run("exit 9")).toMatchObject({ ok: false, error: "it stopped with code 9" });
    expect(pythonError("FileNotFoundError: no such file '/tmp/cinema-ab12/in/01-x.glb'")).toBe("FileNotFoundError: no such file 'a file'");
    expect(pythonError("Blender quit")).toBe("");
  });

  it("is not called a Blender that is missing when it was killed or ran out of time", async () => {
    expect(await run("kill -9 $$")).toMatchObject({ ok: false, error: "the machine stopped it (SIGKILL), most likely for memory" });
    expect(await run("exec sleep 30", 5_000)).toMatchObject({ ok: false, error: "it ran past its 5 seconds" });
    expect(await blenderRunner({ bin: join(dir, "nothing"), workDir: dir })({ script: "", move: false, timeoutMs: 5_000 })).toMatchObject({ ok: false, error: `${join(dir, "nothing")} could not be started` });
  });
});
