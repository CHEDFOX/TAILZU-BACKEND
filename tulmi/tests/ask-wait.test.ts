/**
 * XOBE'S SMALL CREATURE WHILE AN ASK IS OUT (docs/talk-door.md "While you wait"): one of the eight an ask, in one place at a time, and the
 * place is what is really happening: beside the message, over the box, in the line. Its hand holds the stop sign; the box's own keys are left alone.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Condition, Node } from "../../shared/types/sdui.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { stepWords, TOGETHER } = await import("../src/live/askStream.js");
const { waitAt } = await import("../src/experience/bots/askWait.js");
const { WAIT_LOOPS, WAIT_PICTURES, waitPictureName, whoWaits } = await import("../src/experience/bots/waitXobe.js");
const { TALK_API } = await import("../scripts/bots-render/samples/talk.js");
const { CALL_COLOUR_NAMES } = await import("../src/experience/bots/callXobe.js");

type State = Record<string, unknown>;
const read = (s: State, p: string): unknown => p.split(".").reduce<unknown>((o, k) => (o as State | undefined)?.[k], s);
/** The app's own reading of a condition (actions.ts), for the kinds used here. */
function holds(c: Condition, s: State): boolean {
  const x = c as Record<string, never>;
  const word = (p: string): string => String(read(s, p) ?? "");
  if ("all" in x) return (x.all as Condition[]).every((y) => holds(y, s));
  if ("any" in x) return (x.any as Condition[]).some((y) => holds(y, s));
  if ("not" in x) return !holds(x.not, s);
  if ("truthy" in x) return !!read(s, x.truthy);
  if ("falsy" in x) return !read(s, x.falsy);
  if ("eq" in x) return read(s, x.eq[0]) === x.eq[1];
  if ("contains" in x) return word(x.contains[0]).includes(x.contains[1]);
  if ("startsWith" in x) return word(x.startsWith[0]).startsWith(x.startsWith[1]);
  if ("endsWith" in x) return word(x.endsWith[0]).endsWith(x.endsWith[1]);
  throw new Error(JSON.stringify(c));
}
const STAGES: Array<[string, (typeof WAIT_LOOPS)[number]]> = [
  ["reading", "got"], ["thinking", "peek"],
  ["tool:web_search", "search"], ["tool:research", "search"], ["researching", "search"], ["tool:search_knowledge", "search"], ["code:grep", "search"], ["tool:calendar_list", "search"],
  ["tool:tasks_list", "search"], ["tool:code_ask", "search"], ["code:read:src/Writing.ts", "search"],
  ["tool:read_page", "read"], ["reading_code", "read"], ["code:locate", "read"], ["code:read:", "read"], ["tool:gmail_find", "read"],
  ["writing", "write"], ["code:write", "write"], ["tool:artifact_make", "write"], ["designing", "write"], ["planning", "write"], ["visual", "write"], ["starting_job", "write"], ["working", "write"],
];

describe("where he is", () => {
  const at = waitAt("asking");
  const places = (s: State): string[] => WAIT_LOOPS.filter((l) => holds(at[l], s));

  it("is one place for every step there is, whoever answers", () => {
    expect(places({ asking: true, reply: null })).toEqual(["got"]);
    for (const [stage, loop] of STAGES) for (const by of ["", "Chamen · "]) {
      expect([stage, places({ asking: true, reply: { step: by + stepWords(stage) } })]).toEqual([stage, [loop]]);
    }
    expect(places({ asking: true, reply: { step: TOGETHER } })).toEqual(["write"]);
  });

  it("says it once the answer is coming, and nowhere when nothing is out", () => {
    for (const [stage] of STAGES) {
      expect(places({ asking: true, reply: { step: stepWords(stage), text: "Three" } })).toEqual(["say"]);
      expect(places({ asking: false, reply: { step: stepWords(stage), text: "Three" } })).toEqual([]);
    }
  });
});

describe("who he is", () => {
  it("stays the same for one ask, and every creature has its turn", () => {
    const got = Array.from({ length: 400 }, (_x, i) => whoWaits("u", `turn-${i}`));
    expect(whoWaits("u", "turn-7")).toBe(got[7]);
    for (const c of CALL_COLOUR_NAMES) expect(got.filter((g) => g === c).length).toBeGreaterThan(25);
  });

  it("has every picture shipped, and small", () => {
    const dir = path.join(process.cwd(), "faces", "wait");
    expect(readdirSync(dir).sort()).toEqual(CALL_COLOUR_NAMES.flatMap((c) => WAIT_PICTURES.map((l) => waitPictureName(c, l))).sort());
    for (const c of CALL_COLOUR_NAMES) expect(WAIT_PICTURES.reduce((a, l) => a + statSync(path.join(dir, waitPictureName(c, l))).size, 0)).toBeLessThan(700_000);
  });
});

describe("in the chat with Xobe", () => {
  const build = async (id: string, client: "phone" | "desktop", can: string[]): Promise<{ nodes: Node[]; lint: unknown[] }> => {
    const s = await buildBotsScreen({ screenId: id, client, params: {}, tzOffsetMinutes: IST, user: { id: "00000000-0000-4000-8000-00000000aaaa" }, can: new Set(can), desk: { pages: false, notes: false } }, fakeDeps({ jobs: [], tasks: [], api: TALK_API }));
    return { nodes: walk(s.root!), lint: lintTree(s.root!) };
  };
  const pictures = (nodes: Node[]): string[] => nodes.filter((n) => n.type === "Image").map((n) => String((n.props?.source as { url?: string } | undefined)?.url ?? "")).filter((u) => u.includes("/faces/wait/"));
  const CAN = ["BotsKit", "BotsMotion", "BotBuddy", "BotBuddyCarry", "BotMoments", "AskStream"];

  for (const client of ["phone", "desktop"] as const) for (const marks of [[], ["MentionField", "MentionCommands"]]) {
    it(`is one creature in every picture, with its sign for Stop (${client}${marks.length ? ", the / box" : ""})`, async () => {
      const { nodes, lint } = await build("bots.talk", client, [...CAN, ...marks]);
      expect(lint).toEqual([]);
      const urls = [...new Set(pictures(nodes))];
      expect(new Set(urls.map((u) => u.split("/").pop()!.split("-")[0])).size).toBe(1);
      expect(urls.map((u) => u.split("/").pop()!.split("-")[1]!.split(".")[0]).sort()).toEqual([...WAIT_PICTURES].sort());
      const stops = nodes.filter((n) => JSON.stringify(n.on ?? null).includes("/v1/ask/stop"));
      expect(stops).toHaveLength(1);
      expect(pictures(walk(stops[0]!))[0]).toContain("-stop.webp");
      expect(nodes.filter((n) => n.type === "Text" && n.props?.content === "Stop")).toEqual([]);
      // In place of the bot at the corner, not beside him.
      expect(nodes.filter((n) => n.type === "BotBuddy" && String(n.props?.life ?? "").startsWith("prepare."))).toEqual([]);
    });
  }

  it("is nowhere else, and not on a build that is told no steps", async () => {
    expect(pictures((await build("bots.ask", "phone", CAN)).nodes)).toEqual([]);
    expect(pictures((await build("bots.home", "phone", CAN)).nodes)).toEqual([]);
    expect(pictures((await build("bots.talk", "phone", CAN.filter((c) => c !== "AskStream"))).nodes)).toEqual([]);
  });
});
