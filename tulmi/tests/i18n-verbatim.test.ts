/**
 * Somebody's own words are not the UI's: a node marked verbatim is never sent to the translator and never
 * rewritten, the mark never leaves the server, and a slow translator cannot hold a screen.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const sent: string[][] = [];
let delayMs = 0;
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (req: { messages: Array<{ content: string }> }) => {
          const input = JSON.parse(req.messages[1]!.content.split("Input JSON:\n")[1]!) as string[];
          sent.push(input);
          if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
          return { choices: [{ message: { content: JSON.stringify({ items: input.map((s) => `[xx] ${s}`) }) } }] };
        },
      },
    };
  },
}));

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";

const { localize, LOCALIZE_WAIT_MS } = await import("../src/experience/i18n.js");
const { verbatim } = await import("../src/experience/verbatim.js");

// What is translated is kept in a folder beside where the server runs: here, one of its own.
const home = mkdtempSync(join(tmpdir(), "i18n-"));
vi.spyOn(process, "cwd").mockReturnValue(home);
afterAll(() => rmSync(home, { recursive: true, force: true }));

// Fresh words every run: the translation cache is on disk and would remember an earlier run.
const U = Math.random().toString(36).slice(2, 8);
const t = (content: string, extra: Record<string, unknown> = {}) => ({ type: "Text", props: { content, ...extra } });
const screen = (mine: string) => ({
  screenId: "x",
  title: "Chat",
  root: { type: "Column", children: [t(`Send a message ${U}`), verbatim({ type: "Column", children: [t(mine)] })] },
}) as never;
const texts = (r: any): string[] => r.root.children.flatMap((c: any) => c.props?.content ? [c.props.content] : c.children.map((k: any) => k.props.content));

describe("verbatim words", () => {
  it("are not sent to the translator and come back unchanged, with no mark", async () => {
    sent.length = 0;
    const out = await localize(screen("My own secret words"), "fr");
    expect(sent.flat()).toContain(`Send a message ${U}`);
    expect(sent.flat()).not.toContain("My own secret words");
    expect(texts(out)).toEqual([`[xx] Send a message ${U}`, "My own secret words"]);
    expect(JSON.stringify(out)).not.toContain("verbatim");
  });

  it("lose the mark for an English reader too, and the input is not mutated", async () => {
    const resp = screen("Hello there");
    const out = await localize(resp, "en");
    expect(JSON.stringify(out)).not.toContain("verbatim");
    expect(texts(out)).toEqual([`Send a message ${U}`, "Hello there"]);
    expect(JSON.stringify(resp)).toContain("verbatim");
  });

  it("a screen with only verbatim words asks the translator for nothing", async () => {
    sent.length = 0;
    const resp = { screenId: "y", root: verbatim(t("just mine")) } as never;
    const out: any = await localize(resp, "es");
    expect(sent).toEqual([]);
    expect(out.root.props).toEqual({ content: "just mine" });
  });
});

describe("the bounded wait", () => {
  it("lets a slow translator finish behind the response; the next fetch has it", async () => {
    sent.length = 0;
    delayMs = LOCALIZE_WAIT_MS + 600;
    const resp = () => ({ screenId: "z", root: t(`A slow phrase ${U}`) }) as never;
    const t0 = Date.now();
    const first: any = await localize(resp(), "de");
    expect(Date.now() - t0).toBeLessThan(LOCALIZE_WAIT_MS + 400);
    expect(first.root.props.content).toBe(`A slow phrase ${U}`);
    await new Promise((r) => setTimeout(r, 900));
    delayMs = 0;
    const second: any = await localize(resp(), "de");
    expect(second.root.props.content).toBe(`[xx] A slow phrase ${U}`);
    expect(sent.length).toBe(1);
  });
});
