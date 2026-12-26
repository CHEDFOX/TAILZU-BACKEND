// "Explain the Pythagorean theorem": an idea taught on a board over the screen, drawn as it is said (agent/lesson.ts).
import { describe, expect, it } from "vitest";
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { EventSink } = await import("../src/agent/protocol.js");
const { runStep } = await import("../src/agent/run.js");
const { wantsLesson, teach, sayMs, LESSON_MAX_TOKENS } = await import("../src/agent/lesson.js");
const { stableBlock } = await import("../src/principles/roles.js");

const LESSON = [
  "TITLE The Pythagorean theorem",
  "DRAW PATH (300,650) (300,350) (700,650) CLOSED",
  "DRAW PATH (300,610) (340,610) (340,650)",
  "SAY Take any right triangle: one corner is a perfect square corner.",
  "DRAW LABEL (245,500) \"a = 3\"",
  "DRAW LABEL (500,705) \"b = 4\"",
  "DRAW LABEL (540,465) \"c = 5\"",
  "SAY Call the short sides a and b, and the long one c.",
  "DRAW LABEL BIG (500,170) \"a^2 + b^2 = c^2\"",
  "DRAW ARROW (600,210) -> (520,480)",
  "DRAW BOX e1",
  "SAY Then a² plus b² is always c²: nine plus sixteen is twenty-five.",
  "CLEAR",
  "SAY That's it. Square the legs, add them, and you have the hypotenuse squared.",
  "",
].join("\n");

const req = (utterance: string, o: Partial<AgentStepRequest> = {}): AgentStepRequest => ({
  runId: "run_lesson1", step: 0, platform: "win", app: "Chrome", utterance,
  screen: { elements: [{ id: "e1", role: "button", label: "Export" }] }, ...o,
});
/** A model that streams `script` in small pieces, as a real one does, and remembers what it was asked. */
function model(script: string) {
  const asked: Array<{ system: string; user: string; think?: string; maxTokens?: number }> = [];
  const plan = (system: string, user: unknown, _s?: AbortSignal, _p?: unknown, think?: string, maxTokens?: number) => {
    asked.push({ system, user: String(user), ...(think ? { think } : {}), ...(maxTokens ? { maxTokens } : {}) });
    return (async function* () { for (let i = 0; i < script.length; i += 17) yield { delta: script.slice(i, i + 17), model: "m-teacher" }; })();
  };
  return { plan, asked };
}
async function step(r: AgentStepRequest, script = LESSON) {
  const sent: AgentEvent[] = [];
  const m = model(script);
  const result = await runStep({ req: r, maxSteps: 8, names: ["X0"] }, {
    write: async () => "", rewrite: async () => "", plan: m.plan as never,
  }, new EventSink((l) => sent.push(JSON.parse(l))));
  return { sent, asked: m.asked, result };
}
const BOARD = { capabilities: ["UiEvents", "UiBoard", "CardOnDemand"] };

describe("what is a lesson", () => {
  it("an idea to be explained is; something on their screen is not", () => {
    expect(wantsLesson("explain the pythagorean theorem")).toBe("the pythagorean theorem");
    expect(wantsLesson("Hey Blip, can you please explain pythagoras theorem?")).toBe("pythagoras theorem");
    expect(wantsLesson("teach me about photosynthesis")).toBe("photosynthesis");
    expect(wantsLesson("explain to me how compound interest works")).toBe("compound interest works");
    expect(wantsLesson("help me understand recursion")).toBe("recursion");
    expect(wantsLesson("what is a derivative on a board")).toBe("a derivative");
    for (const s of ["explain this", "explain this error", "explain what's on my screen", "explain the code", "can you explain it",
      "how to fix this", "where is export", "what is a derivative", "explain"]) {
      expect(wantsLesson(s), s).toBeNull();
    }
  });
});

describe("a lesson on the board", () => {
  it("opens the board, then each step's drawing and its sentence, paced to the voice, and done; no planner", async () => {
    const r = await step(req("explain the pythagorean theorem", BOARD));
    expect(r.result.path).toBe("lesson");
    expect(r.result.model).toBe("m-teacher");
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]!.system).toBe(stableBlock("ask_lesson"));
    expect(r.asked[0]!.maxTokens).toBe(LESSON_MAX_TOKENS);
    expect(r.asked[0]!.think).toBe("medium");
    expect(r.asked[0]!.user).toContain("Teach: the pythagorean theorem");
    const kinds = r.sent.map((e) => (e.t === "ui" ? `ui:${Object.keys((e as { data: object }).data).join("+")}` : e.t));
    expect(kinds).toEqual(["heard", "ui:open+title", "ui:items+after", "say", "ui:items+after", "say", "ui:items+after", "say", "ui:clear+after", "say", "done"]);
    const ui = r.sent.filter((e): e is Extract<AgentEvent, { t: "ui" }> => e.t === "ui").map((e) => e.data as Record<string, unknown>);
    expect(ui[0]).toEqual({ open: true, title: "The Pythagorean theorem" });
    expect(ui[1]!.items).toEqual([
      { kind: "path", points: [[300, 650], [300, 350], [700, 650]], closed: true },
      { kind: "path", points: [[300, 610], [340, 610], [340, 650]] },
    ]);
    // The key line written large, TeX made plain; a mark on a screen element (an id) is no place on a board.
    expect(ui[3]!.items).toEqual([
      { kind: "label", at: [500, 170], text: "a² + b² = c²", size: 64 },
      { kind: "arrow", from: [600, 210], to: [520, 480] },
    ]);
    // Each step waits for the sentences before it.
    const says = r.sent.filter((e) => e.t === "say").map((e) => (e as { text: string }).text);
    expect(ui.slice(1).map((d) => d.after)).toEqual([0, sayMs(says[0]!), sayMs(says[0]!) + sayMs(says[1]!), sayMs(says[0]!) + sayMs(says[1]!) + sayMs(says[2]!)]);
    expect(says[2]).toBe("Then a² plus b² is always c²: nine plus sixteen is twenty-five.");
  });

  it("only on a device with a board, and only for an idea: otherwise the planner answers as ever", async () => {
    const plain = await step(req("explain the pythagorean theorem", { capabilities: ["UiEvents"] }), "SAY a² + b² = c².\nDONE\n");
    expect(plain.result.path).toBe("model");
    expect(plain.sent.some((e) => e.t === "ui")).toBe(false);
    const screen = await step(req("explain this error", BOARD), "SAY It means the file is missing.\nDONE\n");
    expect(screen.result.path).toBe("model");
  });

  it("a model that writes no lesson opens no board: the planner answers in its place", async () => {
    const r = await step(req("explain entropy", BOARD), "Sorry, I can't.\n");
    expect(r.result.path).toBe("model");
    expect(r.sent.some((e) => e.t === "ui")).toBe(false);
    expect(r.sent.filter((e) => e.t === "say")).toHaveLength(1);
    expect(r.sent.at(-1)!.t).toBe("done");
  });

  it("what a board cannot teach is passed on, before anything has opened, to the planner that can look it up", async () => {
    const asked: string[] = [];
    const sent: AgentEvent[] = [];
    const result = await runStep({ req: req("explain how the new income tax slabs work", BOARD), maxSteps: 8, names: ["X0"] }, {
      write: async () => "", rewrite: async () => "",
      plan: ((system: string) => { asked.push(system); return (async function* () { yield { delta: system === stableBlock("ask_lesson") ? "PASS\n" : "SAY Up to 12 lakh is free of tax.\nDONE\n", model: "m" }; })(); }) as never,
    }, new EventSink((l) => sent.push(JSON.parse(l))));
    expect(asked[0]).toBe(stableBlock("ask_lesson"));
    expect(asked).toHaveLength(2);
    expect(result.path).toBe("model");
    expect(sent.filter((e) => e.t === "ui")).toHaveLength(0);
    expect(sent.filter((e) => e.t === "say").map((e) => (e as { text: string }).text)).toEqual(["Up to 12 lakh is free of tax."]);
  });

  it("what to choose, and what was just talked about, never reach the board, unless they ask for the board", async () => {
    const answer = "SAY The Nothing Phone 3a.\nDONE\n";
    for (const s of ["explain which phone is best under 20000", "explain whether renting is better than buying"]) {
      expect((await step(req(s, BOARD), answer)).asked[0]!.system, s).not.toBe(stableBlock("ask_lesson"));
    }
    const web = await runStep({ req: req("explain the pythagorean theorem", BOARD), maxSteps: 8, names: ["X0"], decided: () => ({ do: "answer", web: true }) }, {
      write: async () => "", rewrite: async () => "", plan: model(answer).plan as never,
    }, new EventSink(() => {}));
    expect(web.path).toBe("model");
    expect((await step(req("explain which sorting algorithm is best on a board", BOARD))).result.path).toBe("lesson");
  });

  it("the lesson's teacher keeps Ask's manner and the board's rules", async () => {
    const r = await step(req("explain the pythagorean theorem", BOARD));
    expect(r.asked[0]!.user).toMatch(/They are the boss/);
    expect(stableBlock("ask_lesson")).toMatch(/0 to 1000/);
    expect(stableBlock("ask_lesson")).toMatch(/never TeX/);
  });

  it("teach() on its own reads lines split anywhere in the stream", async () => {
    const sent: AgentEvent[] = [];
    const m = model("TITLE Ohm's law\nDRAW LABEL (500,500) \"V = I × R\"\nSAY Voltage is current times resistance.");
    const out = await teach(req("explain ohm's law"), "ohm's law", "explain ohm's law", { plan: m.plan as never }, new EventSink((l) => sent.push(JSON.parse(l))));
    expect(out).toEqual({ model: "m-teacher", steps: 1 });
    expect(sent.map((e) => e.t)).toEqual(["ui", "ui", "say"]);
  });
});

describe("something in front of them is looked at, not taught", () => {
  it("the picture, diagram or video on their screen is no lesson; an idea still is", () => {
    for (const q of ["explain the diagram", "explain what's happening in this video", "explain the equation on my screen", "explain the slide", "break down the chart in this picture"]) expect(wantsLesson(q), q).toBeNull();
    for (const q of ["explain the equation of a circle", "explain the water cycle", "explain photosynthesis", "explain how the image sensor works"]) expect(wantsLesson(q), q).not.toBeNull();
  });
});
