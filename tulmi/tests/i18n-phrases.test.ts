/**
 * PHRASES WITH HOLES (src/experience/say.ts), and what the localizer does with them (src/experience/i18n.ts).
 *
 *   ONE STRING FOR EVERYBODY   "{who} said done" is sent once, whoever said it: no name, no time and no place of a person's goes to a translator
 *   ITS PLACE IN THE SENTENCE  the hole stands where the language wants it, and what fills it is put back after
 *   NEVER A BROKEN LINE        a translation that lost a hole is not used; the mark never leaves the server, for any reader
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const sent: string[] = [];
/** How each phrase comes back: turned round, so a hole has to be found where it now is. */
let said = (s: string): string => `<${s.split(" ").reverse().join(" ")}>`;
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (req: { messages: Array<{ content: string }> }) => {
          const input = JSON.parse(req.messages[1]!.content.split("Input JSON:\n")[1]!) as string[];
          sent.push(...input);
          return { choices: [{ message: { content: JSON.stringify({ items: input.map((s) => said(s)) }) } }] };
        },
      },
    };
  },
}));

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";

// The translations it keeps go to a folder of their own, not into the repo.
vi.spyOn(process, "cwd").mockReturnValue(mkdtempSync(join(tmpdir(), "x0-phrases-")));

const { localize } = await import("../src/experience/i18n.js");
const { lineText, phraseText, phrasesOf, PHRASES_PROP, saying, v, w } = await import("../src/experience/say.js");
type Line = import("../src/experience/say.js").Line;

// Fresh words every run: the translation cache is on disk and would remember an earlier run.
const U = Math.random().toString(36).slice(2, 8).replace(/\d/g, "q");
const node = (line: Line) => saying({ type: "Text", props: { size: 14 } } as never, line);
const screen = (...lines: Line[]) => ({ screenId: "x", root: { type: "Column", children: lines.map(node) } }) as never;
const texts = (r: any): string[] => r.root.children.map((c: any) => c.props.content);

describe("a phrase", () => {
  it("fills its holes, and a line puts a dot between its phrases", () => {
    expect(phraseText(w("{who} said done", { who: "Dad" }))).toBe("Dad said done");
    expect(phraseText(w("{n} of {of} packed", { n: 3, of: 6 }))).toBe("3 of 6 packed");
    expect(lineText([w("Done, you said yes"), v("Gmail")])).toBe("Done, you said yes · Gmail");
    expect(lineText([])).toBe("");
    expect(lineText([v(""), w("Done")])).toBe("Done");
  });
  it("never looks for a hole in what fills one", () => {
    expect(phraseText(w("{who} said {what}", { who: "{what}", what: "yes" }))).toBe("{what} said yes");
    expect(phraseText(w("Waiting on {who}", { who: "$& {n}" }))).toBe("Waiting on $& {n}");
  });
  it("keeps the English words when a translation lost a hole, and leaves a name alone", () => {
    expect(phraseText(w("{who} said done", { who: "Dad" }), () => "fertig")).toBe("Dad said done");
    expect(phraseText(w("{who} said done", { who: "Dad" }), () => "Fertig, sagt {who}")).toBe("Fertig, sagt Dad");
    expect(phraseText(v("Dad"), () => "Papa")).toBe("Dad");
  });
  it("starting with @ or a hole filled with one is still words, not the name of a label", () => {
    const n = node([v("@rahul"), w("Done")]);
    expect(n.props!.content).toBe("\\@rahul · Done");
    expect(node([w("{who} said done", { who: "@asha" })]).props!.content).toBe("\\@asha said done");
  });
});

describe("the localizer, on a node that says a line", () => {
  it("sends each phrase once with its holes, never what goes into them, and fills them where the language put them", async () => {
    sent.length = 0;
    const words = `{who} said done ${U}`;
    const out = await localize(screen([w(words, { who: "Dad" })], [w(words, { who: "Aunt Meera" }), v("BESCOM")]), "fr");
    expect(sent.filter((s) => s.includes(U))).toEqual([words]);
    expect(sent.join("\n")).not.toMatch(/Dad|Meera|BESCOM/);
    expect(texts(out)).toEqual([`<${U} done said Dad>`, `<${U} done said Aunt Meera> · BESCOM`]);
    expect(JSON.stringify(out)).not.toContain(PHRASES_PROP);
  });
  it("uses the English words when what came back lost a hole", async () => {
    said = () => "etwas anderes";
    const out = await localize(screen([w(`Waiting on {who} ${U}`, { who: "Rahul" })]), "de");
    said = (s) => `<${s}>`;
    expect(texts(out)).toEqual([`Waiting on Rahul ${U}`]);
  });
  it("gives an English reader the same words, without the mark, and does not change what it was handed", async () => {
    sent.length = 0;
    const resp = screen([w("{n} replies wait for you", { n: 3 })]);
    const out = await localize(resp, "en");
    expect(texts(out)).toEqual(["3 replies wait for you"]);
    expect(sent).toEqual([]);
    expect(JSON.stringify(out)).not.toContain(PHRASES_PROP);
    expect(phrasesOf((resp as any).root.children[0])).toHaveLength(1);
  });
  it("a name that starts with @ is still words in another language", async () => {
    const out = await localize(screen([v("@rahul")]), "fr");
    expect(texts(out)).toEqual(["\\@rahul"]);
  });
});
