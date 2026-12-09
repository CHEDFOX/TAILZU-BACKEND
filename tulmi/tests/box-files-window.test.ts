/**
 * THE WINDOW DRAWS WHAT IS ON THE MESSAGE INSIDE ITS BOX (capability BoxFiles; docs/talk-door.md 3a), AND THE KEYS STAND LEVEL WITH
 * THE WORDS IN EVERY BOX.
 *
 *   a window that says BoxFiles: the phone's row in Talk's box and a bot's chat box, sideways without ScrollX, no chip or strip
 *   above, the sizes kept with the files, the box's send laid over the field's own arrow, the insert card's pictures
 *   its box neither grows nor shrinks in the page's column (a clipping box was squeezed to its borders there)
 *   a window that does not say it gets the old tree, and its + is not moved
 *   level: the + and the keys at the foot of the phone's "/" box, centred in the window's and in the plain box, and the + outside a
 *   bot's chat box lifted by half of what the box is taller than it
 */
import { describe, expect, it, vi } from "vitest";
import type { Node } from "../../shared/types/sdui.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.OPENAI_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.MEDIA_INGEST = "true";
  process.env.SPACES_ENABLED = "true";
});

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, ctxFor, sampleLive } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TALK_API } = await import("../scripts/bots-render/samples/talk.js");
const { lintTree } = await import("../src/experience/bots/lint.js");
const { chatBar } = await import("../src/experience/bots/screens/bots/parts.js");
const { FILES_ON, INSERT_PATHS, insertCard } = await import("../src/experience/bots/ask.js");
const { canBoxFiles } = await import("../src/experience/bots/kit.js");
const { BOX_FILES_CAPABILITY } = await import("../../shared/types/sdui.js");

type Any = Record<string, unknown>;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
function nodes(n: Node, out: Node[] = []): Node[] {
  out.push(n);
  for (const c of n.children ?? []) nodes(c, out);
  return out;
}
const label = (n: Node): string => String((n.props as Any | undefined)?.accessibilityLabel ?? "");
const byLabel = (root: Node, l: string): Node[] => nodes(root).filter((n) => label(n) === l);
const style = (n: Node): Any => (n.style ?? {}) as Any;

const { attach: ATTACH, sizes: SIZES } = INSERT_PATHS;
const PLUS = "Insert a photo or a file";
const without = (gone: string[]) => ({ has: (c: string) => !gone.includes(c) }) as unknown as Set<string>;
/** Every window that is out: neither BoxFiles nor ScrollX. */
const WINDOW = without(["BoxFiles", "ScrollX"]);
/** The window that draws the row in its box: BoxFiles, and still no ScrollX. */
const BOX_WINDOW = without(["ScrollX"]);
const PHONE = without([]);

async function talk(client: "phone" | "desktop", can: Set<string>, params: Record<string, string> = {}) {
  return (await buildBotsScreen({
    screenId: SCREENS.talk, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can, desk: { pages: client === "desktop", notes: true }, ...(client === "phone" ? { platform: "ios" as const } : {}),
  }, fakeDeps({ api: TALK_API as Record<string, unknown> }))).root!;
}
const noMarks = (can: Set<string>) => ({ has: (c: string) => can.has(c) && c !== "MentionCommands" && c !== "MentionField" }) as unknown as Set<string>;
const ctxOf = (can: Set<string>, client: "phone" | "desktop") => ctxFor(SCREENS.chat, client, sampleLive(), { can });
const plainChat = (can: Set<string>, client: "phone" | "desktop") => chatBar(ctxOf(can, client), "plan", "Nudj");
const slashChat = (can: Set<string>, client: "phone" | "desktop") =>
  chatBar(ctxOf(can, client), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });

const isRow = (n: Node): boolean => {
  const v = JSON.stringify(n.visibleIf ?? null);
  return v.includes(`{"truthy":"${ATTACH}.0"}`) && v.includes('{"truthy":"up.name"}');
};
const boxOf = (root: Node): Node | undefined => nodes(root).find((n) => n.children?.[0] && isRow(n.children[0]!));
/** The box's own send: shown only with files and no words. */
const filesNoWords = (path: string) => ({ all: [{ falsy: path }, FILES_ON] });

async function windowBars(can: Set<string>): Promise<Array<[string, Node, string]>> {
  return [
    ["Talk's \"/\" box", await talk("desktop", can), "draft.text"],
    ["Talk's plain box", await talk("desktop", noMarks(can)), "talk"],
    ["a bot's chat, plain box", plainChat(can, "desktop"), "say"],
    ["a bot's chat, \"/\" box", slashChat(can, "desktop"), "sayDraft.text"],
  ];
}

describe("the capability", () => {
  it("is its own name, asked of the build", () => {
    expect(BOX_FILES_CAPABILITY).toBe("BoxFiles");
    expect(canBoxFiles(ctxOf(BOX_WINDOW, "desktop"))).toBe(true);
    expect(canBoxFiles(ctxOf(WINDOW, "desktop"))).toBe(false);
  });
});

describe("a window that says BoxFiles", () => {
  it("draws the row inside the box on all four bars, once, sideways though it has no ScrollX", async () => {
    for (const [name, root] of await windowBars(BOX_WINDOW)) {
      const box = boxOf(root);
      expect(box, name).toBeTruthy();
      expect(nodes(root).filter(isRow), name).toHaveLength(1);
      const r = box!.children![0]!;
      expect(r.type, name).toBe("Scroll");
      expect((r.props as Any).horizontal, name).toBe(true);
      expect(style(box!).overflow, name).toBe("hidden");
      expect(lintTree(root), name).toEqual([]);
    }
  });

  it("has the phone's pieces: 64 pt pictures bound to shots.<i>, file tiles with name and size, a cross each, the one on its way", async () => {
    const box = boxOf(await talk("desktop", BOX_WINDOW))!;
    const images = nodes(box).filter((n) => n.type === "Image");
    expect(images.map((n) => (n.bind as Any).source)).toEqual(Array.from({ length: 8 }, (_, i) => `shots.${i}`));
    const squares = nodes(box).filter((n) => style(n).width === 64 && style(n).height === 64);
    expect(squares.length).toBe(9);
    expect(byLabel(box, "Remove this file")).toHaveLength(8);
    expect(nodes(box).some((n) => (n.bind as Any | undefined)?.content === `${SIZES}.3`)).toBe(true);
    expect(nodes(box).some((n) => (n.bind as Any | undefined)?.content === "up.percent")).toBe(true);
  });

  it("nothing above the box: no chip, no strip, and the sizes go and come back with every send", async () => {
    for (const [name, root] of await windowBars(BOX_WINDOW)) {
      const box = boxOf(root)!;
      expect(nodes(root).filter((n) => (n.bind as Any | undefined)?.content === "sent.name"), name).toHaveLength(0);
      expect(byLabel(root, "Remove this file").length, name).toBe(byLabel(box, "Remove this file").length);
      expect(JSON.stringify(root), name).toContain("sentSizes");
    }
  });

  it("the box's send stands over the field's own faint arrow, only with files and no words, and sends the files", async () => {
    for (const [name, root, path] of (await windowBars(BOX_WINDOW)).filter(([n]) => n.includes("\"/\""))) {
      const holders = nodes(root).filter((n) => same(n.visibleIf, filesNoWords(path)));
      expect(holders, name).toHaveLength(1);
      expect(style(holders[0]!), name).toMatchObject({ position: "absolute", top: 0, bottom: 0, right: 8, justifyContent: "center" });
      const send = byLabel(holders[0]!, "Send")[0]!;
      expect(JSON.stringify(send.on), name).toContain("$state.sentFiles");
    }
  });

  it("Talk's box stands in the page's column: it neither grows nor shrinks there", async () => {
    for (const root of [await talk("desktop", BOX_WINDOW), await talk("desktop", noMarks(BOX_WINDOW))]) {
      const s = style(boxOf(root)!);
      expect(s.flexShrink).toBe(0);
      expect(s.flexGrow).toBeUndefined();
    }
  });

  it("the insert card shows the pictures too, where a window without it shows their names", () => {
    const card = (can: Set<string>) => JSON.stringify(insertCard(ctxOf(can, "desktop"), "say"));
    expect(card(BOX_WINDOW)).toContain('"bind":{"source":"shots.0"}');
    expect(card(WINDOW)).not.toContain('"bind":{"source":"shots.0"}');
    expect(card(WINDOW)).toContain('"bind":{"content":"attach.0.name"}');
  });
});

describe("a window that does not say BoxFiles", () => {
  it("has no row, no sizes and no box send, and its + outside a chat box is where it always was", async () => {
    for (const [name, root, path] of await windowBars(WINDOW)) {
      expect(boxOf(root), name).toBeUndefined();
      expect(JSON.stringify(root), name).not.toContain(SIZES);
      expect(nodes(root).some((n) => same(n.visibleIf, filesNoWords(path))), name).toBe(false);
    }
    for (const bar of [plainChat(WINDOW, "desktop"), slashChat(WINDOW, "desktop")]) {
      const outer = bar.children!.find((n) => n.children?.some((c) => label(c) === PLUS));
      expect(outer).toBeTruthy();
    }
  });
});

describe("the keys stand level with the words", () => {
  it("the phone's \"/\" box: the + and the keys at the foot, 8 up, as the field's own arrow is (52 of field: 8, a 36 line, 8)", async () => {
    const root = await talk("phone", PHONE);
    const box = boxOf(root)!;
    const fieldRow = box.children![1]!;
    expect(style(fieldRow)).toMatchObject({ paddingVertical: 4 });
    const plusHolder = fieldRow.children![0]!;
    expect(byLabel(plusHolder, PLUS)).toHaveLength(1);
    expect(style(plusHolder)).toMatchObject({ alignSelf: "flex-end", paddingBottom: 8 });
    expect(style(byLabel(plusHolder, PLUS)[0]!)).toMatchObject({ width: 36, height: 36 });
    const sendHolder = nodes(fieldRow).find((n) => same(n.visibleIf, filesNoWords("draft.text")))!;
    expect(style(sendHolder)).toMatchObject({ alignSelf: "flex-end", paddingBottom: 8 });
    expect(style(byLabel(sendHolder, "Send")[0]!)).toMatchObject({ width: 36, height: 36 });
  });

  it("the window's \"/\" box: the field is one line, so the + and the box's send are centred in the row", async () => {
    const box = boxOf(await talk("desktop", BOX_WINDOW))!;
    const fieldRow = box.children![1]!;
    expect(style(fieldRow).alignItems).toBe("center");
    expect(style(fieldRow.children![0]!)).toMatchObject({ alignSelf: "center" });
  });

  it("the plain boxes: one row, centred, so the + inside, the field's line and the send share a middle", async () => {
    for (const [name, root] of [
      ["phone", await talk("phone", noMarks(PHONE))],
      ["window", await talk("desktop", noMarks(BOX_WINDOW))],
    ] as const) {
      const fieldRow = boxOf(root)!.children![1]!;
      expect(style(fieldRow).alignItems, name).toBe("center");
      expect(byLabel(fieldRow, PLUS), name).toHaveLength(1);
    }
  });

  it("the + outside a bot's chat box is lifted by half of what the box is taller than it (46) on one line", () => {
    const lift = (bar: Node): unknown => {
      const r = bar.children!.find((n) => n.children?.some((c) => byLabel(c, PLUS).length))!;
      const holder = r.children!.find((c) => byLabel(c, PLUS).length)!;
      expect(style(r).alignItems).toBe("flex-end");
      return label(holder) === PLUS ? 0 : style(holder).paddingBottom;
    };
    // The phone's "/" box is 62 (52 + 4 + 4 + the frame), its plain box 54 (44 + 4 + 4 + the frame), the window's "/" box 50.
    expect(lift(slashChat(PHONE, "phone"))).toBe(8);
    expect(lift(plainChat(PHONE, "phone"))).toBe(4);
    expect(lift(plainChat(BOX_WINDOW, "desktop"))).toBe(4);
    expect(lift(slashChat(BOX_WINDOW, "desktop"))).toBe(2);
    // A window that does not say BoxFiles keeps its + as it was.
    expect(lift(plainChat(WINDOW, "desktop"))).toBe(0);
    expect(lift(slashChat(WINDOW, "desktop"))).toBe(0);
  });
});
