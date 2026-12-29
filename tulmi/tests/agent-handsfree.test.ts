/**
 * Ask doing what was asked with as little back-and-forth as can be: "open <app or site>" with no model, a question that
 * goes on into a request read as the request, the files a request is about found by what people call them, and "This
 * computer" there with the connected apps off.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { commandText, grammar, modeOf } = await import("../src/agent/grammar.js");
const { FILES_ASK, deviceRuntime } = await import("../src/connectors/index.js");

const open = (said: string, labels: string[] = []) =>
  grammar(commandText(said), "mac", labels.map((label, i) => ({ id: `e${i + 1}`, role: "button", label })));

describe("open, start, go to: an app or a site with no model", () => {
  it("opens apps and sites people open by name, with 'my' or 'the' before them", () => {
    expect(open("open my spotify")).toEqual({ kind: "open", app: "Spotify" });
    expect(open("go to youtube")).toEqual({ kind: "open", app: "Youtube" });
    expect(open("start zoom")).toEqual({ kind: "open", app: "Zoom" });
    expect(open("open the calculator")).toEqual({ kind: "open", app: "Calculator" });
    expect(open("open file explorer")).toEqual({ kind: "open", app: "File Explorer" });
    expect(open("launch Figma app")).toEqual({ kind: "open", app: "Figma" });
  });
  it("leaves the screen's own things to the model", () => {
    expect(open("open settings")).toBeNull();
    expect(open("go to settings")).toBeNull();
    expect(open("start the timer")).toBeNull();
    expect(open("open spotify", ["Spotify"])).toBeNull();
    expect(open("open the inbox")).toBeNull();
  });
});

describe("a question that goes on into a request is the request", () => {
  it("reads find-and-do as a command", () => {
    expect(modeOf("find my resume and open it")).toBe("do");
    expect(modeOf("where's the invoice from Amazon, move it to Taxes")).toBe("do");
    expect(modeOf("find my tax pdf")).toBe("do");
    expect(modeOf("look for the screenshots I took yesterday")).toBe("do");
  });
  it("keeps questions questions", () => {
    expect(modeOf("where's export?")).toBe("show");
    expect(modeOf("how do I turn on captions and then share?")).toBe("show");
    expect(modeOf("what does this error mean")).toBe("show");
    expect(modeOf("find the export button")).toBe("show");
  });
});

describe("a request about files is offered the file tools", () => {
  it("knows files by what people call them", () => {
    for (const s of ["open my resume", "where's the budget spreadsheet", "send the boarding pass", "the pdf I downloaded", "budget.xlsx", "my payslip from June"]) {
      expect(FILES_ASK.test(s), s).toBe(true);
    }
    expect(FILES_ASK.test("open slack and say hi")).toBe(false);
  });
});

describe("This computer with the connected apps off", () => {
  const req = (said: string, capabilities = ["DeviceFiles"], platform = "mac") => ({
    runId: "run_handsfree1", step: 0, platform, app: "Finder", utterance: said, capabilities, screen: { elements: [] },
  }) as never;
  it("offers the file tools on a desktop that has them, for a request about files", async () => {
    const rt = deviceRuntime();
    const plan = await rt.cards(req("find my resume"), "find my resume");
    expect(plan).not.toBeNull();
    const msg = plan!.message("<said>find my resume</said>", []);
    expect(msg).toContain("this-computer.find_files");
    expect(msg).toContain("do it at once when one result is clearly it");
    // Any other words: the short list of the same tools (connectors-light.test.ts), not the whole lesson.
    const other = await rt.cards(req("scroll down"), "scroll down");
    expect(other).toMatchObject({ light: true });
    expect(other!.message("<said>scroll down</said>", [])).not.toContain("do it at once when one result is clearly it");
    expect(await rt.cards(req("find my resume", []), "find my resume")).toBeNull();
  });
  it("reads a USE for them and refuses any other app", async () => {
    const rt = deviceRuntime();
    const o = await rt.use("run_handsfree1", "find my resume", { verb: "USE", connector: "this-computer", tool: "find_files", args: { name: "resume" } } as never, { allowWrite: true, platform: "mac", capabilities: ["DeviceFiles"] });
    expect(o).toMatchObject({ kind: "device", tool: "find_files", risk: "read", args: { name: "resume" } });
    const other = await rt.use("run_handsfree1", "x", { verb: "USE", connector: "notion", tool: "search", args: {} } as never, { allowWrite: true });
    expect(other.kind).toBe("stopped");
  });
});

describe("said to it, not about the screen: a goodbye closes the conversation", () => {
  it("BYE says its line, tells a device that takes flow to close, and ends the step", async () => {
    const { LineReader, parseLine } = await import("../src/agent/lines.js");
    const line = parseLine("BYE Okay, call me when you need me.", "mac")!;
    expect(line).toEqual({ verb: "BYE", text: "Okay, call me when you need me." });
    const withFlow = new LineReader(new Set(), "do", { flow: true });
    expect(withFlow.read(line)).toEqual([
      { emit: { t: "say", text: "Okay, call me when you need me." } },
      { emit: { t: "flow", v: 1, afterAnswer: "close" } },
      { emit: { t: "done" } },
    ]);
    expect(withFlow.ended).toBe(true);
    // A device that did not ask for flow instructions is sent none.
    const plain = new LineReader(new Set(), "show", {});
    expect(plain.read(line).map((o) => ("emit" in o ? o.emit.t : ""))).toEqual(["say", "done"]);
  });
  it("the planner is told how, on every step: words said to it are never a task, and BYE is how it leaves", async () => {
    const { agentUserMessage, TALK_NOTE } = await import("../src/agent/prompt.js");
    const msg = agentUserMessage({ runId: "run_handsfree2", step: 0, platform: "mac", app: "Slack", screen: { elements: [] } } as never, "ok you can go", "do", 12);
    expect(msg).toContain(TALK_NOTE);
    expect(TALK_NOTE).toContain("BYE <a short warm line>");
    expect(msg.indexOf(TALK_NOTE)).toBeLessThan(msg.indexOf("<screen>"));
  });
});
