/**
 * THE CLOCK ON ONE PLANNER CALL (agent/llm.ts planStream): silence moves the step on to the next model in time, and an answer
 * that is still being written is not cut for being long, up to a ceiling. One that is cut off says so, for its reader to ask for the rest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

/** What each model does: its pieces, with waits (ms) between them. */
const llm = vi.hoisted(() => ({ asked: [] as string[], plans: new Map<string, () => Iterable<string | number>>() }));
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (body: { model: string }, o: { signal: AbortSignal }) => {
          llm.asked.push(body.model);
          return (async function* () {
            for (const x of llm.plans.get(body.model)!()) {
              if (typeof x === "string") { yield { choices: [{ delta: { content: x } }] }; continue; }
              await new Promise<void>((ok, no) => {
                const t = setTimeout(ok, x);
                o.signal.addEventListener("abort", () => { clearTimeout(t); no(new Error("aborted")); }, { once: true });
              });
            }
          })();
        },
      },
    };
  },
  toFile: async (b: Buffer, name: string) => ({ b, name }),
}));

const { planStream } = await import("../src/agent/llm.js");
type CallRecord = import("../src/agent/llm.js").CallRecord;

beforeEach(() => { vi.useFakeTimers(); llm.asked.length = 0; llm.plans.clear(); });
afterEach(() => { vi.useRealTimers(); });

async function run(o: { timeoutMs?: number; picture?: boolean } = {}) {
  const calls: CallRecord[] = [];
  let text = "";
  let cut = 0;
  const t0 = Date.now();
  const all = (async () => {
    for await (const c of planStream("sys", "u", { models: ["a/one", "b/two"], timeoutMs: o.timeoutMs ?? 6000, breakers: null, log: (c) => calls.push(c), ...(o.picture ? { picture: { deep: false } } : {}) })) { text += c.delta; if (c.cut) cut += 1; }
  })();
  await vi.runAllTimersAsync();
  await all;
  return { text, cut, calls, ms: Date.now() - t0 };
}

const steady = (n: number, gap: number) => function* () { for (let i = 1; i <= n; i++) { yield gap; yield `SAY ${i}.\n`; } yield "DONE\n"; };

describe("a text answer's clock", () => {
  it("starts again with every piece: a steady answer longer than the timeout in all is whole", async () => {
    llm.plans.set("a/one", steady(8, 2500));
    const r = await run();
    expect(r.ms).toBeGreaterThanOrEqual(20_000);
    expect(r.text).toContain("SAY 8.\nDONE");
    expect(llm.asked).toEqual(["a/one"]);
    expect(r.calls.map((c) => c.outcome)).toEqual(["ok"]);
  });

  it("a model that is silent still hands the step on in time", async () => {
    llm.plans.set("a/one", function* () { yield 60_000; yield "SAY late.\n"; });
    llm.plans.set("b/two", function* () { yield "SAY here.\n"; });
    const r = await run();
    expect(r.text).toBe("SAY here.\n");
    expect(r.calls.map((c) => c.outcome)).toEqual(["timeout", "ok"]);
    expect(r.calls[0]!.ms).toBe(6000);
  });

  it("one that stalls in the middle ends a timeout after its last piece and says it was cut; no other model starts over here", async () => {
    llm.plans.set("a/one", function* () { yield 4000; yield "SAY one.\n"; yield 60_000; yield "SAY two.\n"; });
    const r = await run();
    expect(r.text).toBe("SAY one.\n");
    expect(r.ms).toBe(10_000);
    expect(r.cut).toBe(1);
    expect(llm.asked).toEqual(["a/one"]);
  });

  it("one that never stops is ended by the ceiling, well inside the run's time, and is not asked to go on", async () => {
    llm.plans.set("a/one", steady(1000, 1000));
    const r = await run();
    expect(r.ms).toBe(66_000);
    expect(r.text).toContain("SAY 65.");
    expect(r.cut).toBe(0);
    expect(llm.asked).toEqual(["a/one"]);
  });

  it("a picture's keeps its own ceiling", async () => {
    llm.plans.set("a/one", steady(1000, 1000));
    expect((await run({ picture: true, timeoutMs: 9000 })).ms).toBe(75_000);
  });
});
