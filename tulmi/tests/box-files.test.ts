/**
 * WHAT IS ON THE MESSAGE, INSIDE THE TYPE BOX (docs/talk-door.md, "Files in the box"; ask.ts boxFiles and boxSend).
 *
 *   who gets the row: a phone that can upload, on Talk's "/" box, Talk's plain box and a bot's chat bar; nobody else
 *   with nothing attached the box is what it was: the same field row, the same sides, the frame only moved out to hold the row
 *   a picture binds to its own copy (`shots.<i>`), a file to its name and size; each cross takes off that one, in all three lists
 *   the three lists (files, pictures, sizes) stay in step through a pick, a paste, a cross, a send, a failed send and its end
 *   the file on its way: dimmed, its bar, no cross
 *   the box's send for files with no words: only then, the mic and the voice key gone meanwhile, never with the field's own arrow
 *   the plain box's send and its Enter send files with no words
 *   nothing above the box on the phone any more; a window that does not say BoxFiles keeps its chip and its strip
 *   a build without sideways scrolling wraps the row
 *   a window that says BoxFiles: the same row in its box, sideways, the box's send laid over the field's own, the card's pictures
 *   the keys stand level with the words: what the tree says about where each key sits against the field's line
 *   a build that cannot attach, a window without BoxFiles, Home's ask bar, the Ask screen and Xode's code screen get none of it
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
const { fakeDeps, IST, ctxFor, sampleLive } = await import("./support/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TALK_API } = await import("./samples/talk.js");
const { lintTree } = await import("./support/lint.js");
const { chatBar, inputBox } = await import("../src/experience/bots/screens/bots/parts.js");
const { askFiles, boxFiles, boxSend, FILES_ON, insertCard, INSERT_PATHS } = await import("../src/experience/bots/ask.js");
const { pasteAdd, uploadAdd, uploadChip } = await import("../src/experience/bots/media.js");
const { start, failed, done } = await import("../src/experience/bots/askMoment.js");
const { voiceOn } = await import("../src/experience/bots/screens/bots/talkVoice.js");
const { row, text } = await import("../src/experience/bots/kit.js");

type Any = Record<string, unknown>;
const isObj = (v: unknown): v is Any => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function nodes(n: Node, out: Node[] = []): Node[] {
  out.push(n);
  for (const c of n.children ?? []) nodes(c, out);
  return out;
}
/** Every action spec anywhere under x. */
function specs(x: unknown, out: Any[] = []): Any[] {
  if (Array.isArray(x)) { for (const v of x) specs(v, out); return out; }
  if (!isObj(x)) return out;
  if (typeof x.kind === "string") out.push(x);
  for (const v of Object.values(x)) specs(v, out);
  return out;
}
const label = (n: Node): string => String((n.props as Any | undefined)?.accessibilityLabel ?? "");
const byLabel = (root: Node, l: string): Node[] => nodes(root).filter((n) => label(n) === l);

const { attach: ATTACH, shots: SHOTS, sizes: SIZES, most: MOST } = INSERT_PATHS;
const MIC = "Speak, and it is written in the box";
const TALK_KEY = "Talk by voice";
const REMOVE = "Remove this file";

const ALL = { has: () => true } as unknown as Set<string>;
const without = (gone: string[]) => ({ has: (c: string) => !gone.includes(c) }) as unknown as Set<string>;
/** Every window that is out: it says neither BoxFiles nor ScrollX. */
const WINDOW = without(["BoxFiles", "ScrollX"]);
/** A window that draws the row in its box: BoxFiles, and still no ScrollX. */
const BOX_WINDOW = without(["ScrollX"]);

async function talk(client: "phone" | "desktop", can: Set<string>, params: Record<string, string> = {}) {
  return buildBotsScreen({
    screenId: SCREENS.talk, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can, desk: { pages: client === "desktop", notes: true }, ...(client === "phone" ? { platform: "ios" as const } : {}),
  }, fakeDeps({ api: TALK_API as Record<string, unknown> }));
}
async function screen(id: string, client: "phone" | "desktop", can: Set<string>, params: Record<string, string> = {}) {
  return buildBotsScreen({
    screenId: id, client, params, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can, desk: { pages: client === "desktop", notes: true }, ...(client === "phone" ? { platform: "ios" as const } : {}),
  }, fakeDeps({}));
}
const chatCtx = (can: Set<string>, client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.chat, client, sampleLive(), { can });
const plainChat = (can: Set<string>, client: "phone" | "desktop" = "phone") => chatBar(chatCtx(can, client), "plan", "Nudj");
const slashChat = (can: Set<string>, client: "phone" | "desktop" = "phone") =>
  chatBar(chatCtx(can, client), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });

/**
 * What is said of the sizes a message went with. A choice or a follow-up question tapped is a message with no files, so its bubble starts by
 * clearing all three lists of the one before (askMoment.ts start, `bare`): that clearing is on every build, and does nothing where there are none.
 */
const CLEARED = [{ kind: "clearState", path: "sentFiles" }, { kind: "clearState", path: "sentShots" }, { kind: "clearState", path: "sentSizes" }].map((a) => JSON.stringify(a)).join(",");
const sizesKept = (t: unknown): string => JSON.stringify(t).replaceAll(CLEARED, "");

/** The row of files: shown while a file is on the message or on its way. */
const isRow = (n: Node): boolean => {
  const v = JSON.stringify(n.visibleIf ?? null);
  return v.includes(`{"truthy":"${ATTACH}.0"}`) && v.includes('{"truthy":"up.name"}');
};
const rowsIn = (root: Node): Node[] => nodes(root).filter(isRow);
/** The box that holds the row: the row is its first child. */
const boxOf = (root: Node): Node => nodes(root).find((n) => n.children?.[0] && isRow(n.children[0]!))!;

/** The four bars the row is drawn in, on a phone that can upload. */
async function phoneBars(can: Set<string> = ALL): Promise<Array<[string, Node]>> {
  return [
    ["Talk's \"/\" box", (await talk("phone", can)).root!],
    ["Talk's plain box", (await talk("phone", { has: (c: string) => can.has(c) && c !== "MentionField" } as unknown as Set<string>)).root!],
    ["a bot's chat, plain box", plainChat(can)],
    ["a bot's chat, \"/\" box", slashChat(can)],
  ];
}

// ===================================================================== who gets it

describe("who gets the row", () => {
  it("a phone that can upload: once, inside the box, on all four bars", async () => {
    for (const [name, root] of await phoneBars()) {
      expect(rowsIn(root), name).toHaveLength(1);
      const box = boxOf(root);
      expect(box, name).toBeTruthy();
      // The rounded frame holds the row and the field's row under it.
      expect(box.children, name).toHaveLength(2);
      expect((box.style as Any).borderRadius, name).toBeGreaterThan(0);
      expect((box.style as Any).overflow, name).toBe("hidden");
    }
  });

  it("a phone that cannot upload, and the window: no row, no sizes list, no box send", async () => {
    const noUp = without(["FileUpload"]);
    const trees: Array<[string, unknown]> = [
      ...(await phoneBars(noUp)),
      ["Talk in the window", (await talk("desktop", WINDOW)).root],
      ["a bot's chat in the window", plainChat(WINDOW, "desktop")],
      ["a bot's \"/\" chat in the window", slashChat(WINDOW, "desktop")],
    ];
    for (const [name, t] of trees) {
      const json = JSON.stringify(t);
      expect(json, name).not.toContain(SIZES);
      expect(sizesKept(t), name).not.toContain("sentSizes");
      expect(rowsIn(t as Node), name).toHaveLength(0);
      expect(nodes(t as Node).some((n) => JSON.stringify(n.visibleIf ?? null).includes(JSON.stringify(FILES_ON)) && label(n) === "Send"), name).toBe(false);
    }
    // A build that cannot upload has no file pieces at all; the window keeps its own (the strip's crosses), above the box.
    for (const [name, root] of await phoneBars(noUp)) expect(byLabel(root, REMOVE), name).toHaveLength(0);
  });

  it("a bot's chat on a phone that cannot upload: no file paths anywhere", async () => {
    for (const bar of [plainChat(without(["FileUpload"])), slashChat(without(["FileUpload"]))]) {
      expect(JSON.stringify(bar)).not.toMatch(/"attach\.|"shots\.|attachSizes/);
    }
  });

  it("every tree it is drawn in passes the kit's own check", async () => {
    const s = await talk("phone", ALL);
    expect(lintTree(s.root!)).toEqual([]);
    for (const [name, root] of await phoneBars()) expect(lintTree(root), name).toEqual([]);
  });
});

// ===================================================================== nothing attached

describe("with nothing attached the box is what it was", () => {
  const children = [text("x"), row([text("y")])];
  const cases = [
    { radius: 24, pad: 10, padRight: 2, gap: 0, grow: true },
    { radius: 24, pad: 4, grow: true },
    { radius: 28, pad: 18 },
    { radius: 28, pad: 7, grow: true, ink: true },
  ];

  it("the field and its keys keep their own row: the same children and the same sides; the frame only moves out to hold the row", () => {
    const top = boxFiles({ scroll: true });
    for (const o of cases) {
      const was = inputBox(children, o);
      const now = inputBox(children, { ...o, top });
      expect(now.children![0]).toBe(top);
      const inner = now.children![1]!;
      expect(inner.children).toEqual(was.children);
      // Frame and inner row together are the old box's style, plus the clip at the corners and the column that stacks them.
      const merged: Any = { ...(now.style as Any), ...(inner.style as Any) };
      delete merged.overflow;
      expect(merged).toEqual(was.style);
      expect((now.style as Any).flexDirection).toBe("column");
    }
  });

  it("the row itself takes no room until something is on it: it is behind a condition, and so is everything in it", () => {
    const r = boxFiles({ scroll: true });
    expect(r.visibleIf).toEqual({ any: [FILES_ON, { truthy: "up.name" }] });
    for (const tile of r.children!) expect(tile.visibleIf).toBeTruthy();
  });
});

// ===================================================================== the pieces of the row

describe("a picture, a file, and the cross on each", () => {
  const r = boxFiles({ scroll: true });
  const tiles = r.children!.slice(0, MOST);

  it("one slot per file the message can carry, in order, newest at the right, and the one on its way last", () => {
    expect(r.children).toHaveLength(MOST + 1);
    tiles.forEach((t, i) => expect(t.visibleIf).toEqual({ truthy: `${ATTACH}.${i}` }));
    expect(r.children!.at(-1)!.visibleIf).toEqual({ truthy: "up.name" });
  });

  it("a picture is the phone's own copy, bound to shots.<i>, in a rounded square that clips it", () => {
    tiles.forEach((t, i) => {
      const pic = nodes(t).find((n) => same(n.visibleIf, { eq: [`${ATTACH}.${i}.kind`, "image"] }))!;
      expect(pic).toBeTruthy();
      expect(pic.style).toMatchObject({ width: 64, height: 64, borderRadius: 14, overflow: "hidden" });
      const img = nodes(pic).find((n) => n.type === "Image")!;
      expect(img.bind).toEqual({ source: `${SHOTS}.${i}` });
      expect(img.style).toMatchObject({ position: "absolute", width: "100%", height: "100%" });
    });
  });

  it("any other file is a tile as tall as a picture, with its name (two lines) and its size", () => {
    tiles.forEach((t, i) => {
      const file = nodes(t).find((n) => same(n.visibleIf, { not: { eq: [`${ATTACH}.${i}.kind`, "image"] } }))!;
      expect(file).toBeTruthy();
      expect((file.style as Any).height).toBe(64);
      const binds = nodes(file).filter((n) => n.type === "Text").map((n) => [(n.bind as Any | undefined)?.content, (n.props as Any).numberOfLines]);
      expect(binds).toContainEqual([`${ATTACH}.${i}.name`, 2]);
      expect(binds).toContainEqual([`${SIZES}.${i}`, 1]);
    });
  });

  it("each cross takes off that one file, at the same place in all three lists, and nothing else", () => {
    tiles.forEach((t, i) => {
      const cross = byLabel(t, REMOVE);
      expect(cross).toHaveLength(1);
      const does = specs((cross[0]!.on as Any).onPress);
      const leaves = does.filter((a) => a.kind !== "sequence");
      expect(leaves).toEqual([
        { kind: "clearState", path: `${ATTACH}.${i}` },
        { kind: "clearState", path: `${SHOTS}.${i}` },
        { kind: "clearState", path: `${SIZES}.${i}` },
      ]);
      // On the picture's corner: over the top and the right of the tile, ink on paper with a ring.
      const holder = nodes(t).find((n) => (n.style as Any | undefined)?.position === "absolute" && byLabel(n, REMOVE).length)!;
      expect(holder.style).toMatchObject({ top: 0, right: 0 });
      expect(cross[0]!.style).toMatchObject({ width: 22, height: 22, borderRadius: 11, borderWidth: 1 });
      expect((t.style as Any).paddingTop).toBe(6);
      expect((t.style as Any).paddingRight).toBe(6);
    });
  });

  it("the file on its way: dimmed, how far it is as a bar, and no cross", () => {
    const way = r.children!.at(-1)!;
    expect((way.style as Any).opacity).toBeLessThan(1);
    expect(byLabel(way, REMOVE)).toHaveLength(0);
    expect(nodes(way).filter((n) => (n.on as Any | undefined)?.onPress)).toHaveLength(0);
    expect(JSON.stringify(way)).toContain('"gte":["up.pct"');
    // A picture's square while it is a picture being sent, a file's tile otherwise, with its name and how far.
    expect(JSON.stringify(way)).toContain('{"in":["up.kind",["photo","camera","screenshot","clipboard"]]}');
    expect(nodes(way).some((n) => (n.bind as Any | undefined)?.content === "up.name")).toBe(true);
    expect(nodes(way).some((n) => (n.bind as Any | undefined)?.content === "up.percent")).toBe(true);
  });

  it("sideways where the build scrolls that way; else they wrap", () => {
    const x = boxFiles({ scroll: true });
    expect(x.type).toBe("Scroll");
    expect((x.props as Any).horizontal).toBe(true);
    const w = boxFiles({ scroll: false });
    expect(w.type).toBe("Stack");
    expect((w.style as Any).flexWrap).toBe("wrap");
    expect(w.children).toEqual(x.children);
  });

  it("Talk follows the build: ScrollX sideways, without it the wrap", async () => {
    expect(rowsIn((await talk("phone", ALL)).root!)[0]!.type).toBe("Scroll");
    const wrap = rowsIn((await talk("phone", without(["ScrollX"]))).root!)[0]!;
    expect(wrap.type).toBe("Stack");
    expect((wrap.style as Any).flexWrap).toBe("wrap");
  });
});

// ===================================================================== the three lists in step

describe("the files, their pictures and their sizes stay in step", () => {
  const appends = (a: unknown) => specs(a).filter((x) => x.kind === "appendState").map((x) => [x.path, x.value, x.max]);
  const THREE = [[ATTACH, "$state.sent.attachment", MOST], [SHOTS, "$state.sent.pic", MOST], [SIZES, "$state.sent.size", MOST]];

  it("a pick and a paste add to all three, with the same limit; without `sizes` they are as they were", () => {
    expect(appends(uploadAdd("photo", { list: ATTACH, shots: SHOTS, sizes: SIZES, max: MOST }))).toEqual(THREE);
    const paste = pasteAdd({ list: ATTACH, shots: SHOTS, sizes: SIZES, max: MOST });
    expect(paste).toMatchObject({ kind: "uploadFile", pick: "clipboard" });
    expect(appends(paste)).toEqual(THREE);
    expect(appends(uploadAdd("photo", { list: ATTACH, shots: SHOTS, max: MOST }))).toEqual(THREE.slice(0, 2));
  });

  it("in the bars themselves: every upload adds to all three, the card's and the box's paste alike", async () => {
    for (const [name, root] of await phoneBars()) {
      const ups = specs(root).filter((x) => x.kind === "uploadFile");
      expect(ups.length, name).toBeGreaterThan(0);
      for (const u of ups) expect(appends(u), `${name} ${String(u.pick)}`).toEqual(THREE);
      expect(ups.some((u) => u.pick === "clipboard"), name).toBe(true);
    }
  });

  it("the card's Clear takes all three off where the box keeps sizes, and two where it does not", () => {
    const ctx = ctxFor(SCREENS.talk, "phone", sampleLive(), { can: ALL });
    const clears = (n: Node[]) => {
      const clear = nodes(n[0]!).find((x) => label(x) === "Take them all off")!;
      return specs((clear.on as Any).onPress).filter((a) => a.kind === "clearState").map((a) => a.path);
    };
    expect(clears(insertCard(ctx, "talk", { sizes: true }))).toEqual([ATTACH, SHOTS, SIZES]);
    expect(clears(insertCard(ctx, "talk"))).toEqual([ATTACH, SHOTS]);
  });

  it("a send moves all three up with the bubble; a failed send puts the words and all three back; the end clears them", () => {
    const files = { attach: ATTACH, shots: SHOTS, sizes: SIZES };
    const s = start({ message: "$state.talk", from: "talk", busy: "asking", files });
    expect(s.slice(0, 6)).toEqual([
      { kind: "setState", path: "sentFiles", value: `$state.${ATTACH}` },
      { kind: "setState", path: "sentShots", value: `$state.${SHOTS}` },
      { kind: "clearState", path: ATTACH },
      { kind: "clearState", path: SHOTS },
      { kind: "setState", path: "sentSizes", value: `$state.${SIZES}` },
      { kind: "clearState", path: SIZES },
    ]);
    const back = specs(failed({ busy: "asking", from: "talk", files, then: { kind: "refresh" } }).else);
    const put = back.filter((a) => a.kind === "setState").map((a) => [a.path, a.value]);
    expect(put).toContainEqual(["talk", "$state.sent"]);
    expect(put).toContainEqual([ATTACH, "$state.sentFiles"]);
    expect(put).toContainEqual([SHOTS, "$state.sentShots"]);
    expect(put).toContainEqual([SIZES, "$state.sentSizes"]);
    expect(back.filter((a) => a.kind === "clearState").map((a) => a.path)).toEqual(expect.arrayContaining(["sentFiles", "sentShots", "sentSizes"]));
    expect(done({ files: true, sizes: true }).map((a) => (a as Any).path)).toEqual(["sent", "reply", "sentFiles", "sentShots", "sentSizes"]);
    // Without `sizes`, exactly as before.
    expect(done({ files: true })).toEqual(done({ files: true, sizes: false }));
    expect(JSON.stringify(start({ message: "m", busy: "b", files: { attach: ATTACH, shots: SHOTS } }))).not.toContain("sentSizes");
  });

  it("every send in the bars carries the sizes with the files, and the window's does not", async () => {
    for (const [name, root] of await phoneBars()) {
      const sets = specs(root).filter((a) => a.kind === "setState" && a.path === "sentFiles");
      expect(sets.length, name).toBeGreaterThan(0);
      expect(specs(root).filter((a) => a.kind === "setState" && a.path === "sentSizes").length, name).toBe(sets.length);
      expect(specs(root).some((a) => a.kind === "setState" && a.path === SIZES && a.value === "$state.sentSizes"), name).toBe(true);
    }
    const desk = (await talk("desktop", WINDOW)).root!;
    expect(specs(desk).some((a) => a.kind === "setState" && a.path === "sentFiles")).toBe(true);
    expect(sizesKept(desk)).not.toContain("sentSizes");
  });
});

// ===================================================================== the box's send

describe("the airplane over the window's own send key, from the server", () => {
  it("a window that still draws the arrow gets the key's face laid over it: opaque, in the key's place, and it takes no taps", async () => {
    const { deskSendFace } = await import("../src/experience/bots/ask.js");
    const words = { truthy: "draft.text" } as const;
    const [lit, faint] = deskSendFace(words, FILES_ON);
    expect(lit!.visibleIf).toEqual(words);
    expect(faint!.visibleIf).toEqual({ all: [{ not: words }, { not: FILES_ON }] });
    for (const [n, ground] of [[lit!, "#0a0a0a"], [faint!, "#d3d3d3"]] as const) {
      // Where boxSendKey stands (the window's own key is under it), and a click goes through to that key.
      expect(n.style).toMatchObject({ position: "absolute", top: 0, bottom: 0, right: 8, justifyContent: "center", pointerEvents: "none" });
      const disc = n.children![0]!;
      expect(disc.style).toMatchObject({ width: 36, height: 36, borderRadius: 18, backgroundColor: ground });
      expect(disc.children![0]!.props).toMatchObject({ fill: "#ffffff" });
      // Not a button and not named: the window hides its own key beside a "Send" button, and must not hide it for this.
      const text = JSON.stringify(n);
      expect(text).not.toContain("accessibilityLabel");
      expect(text).not.toContain("onPress");
    }
    // Without files in the box there is nothing else to stand aside for.
    expect(deskSendFace(words)[1]!.visibleIf).toEqual({ not: words });
  });

  it("only a window that does not say SendPlane is sent it; a window that does, and every phone, is not", async () => {
    const faces = (root: Node): number => nodes(root).filter((n) => (n.style as Any)?.pointerEvents === "none" && (n.style as Any)?.right === 8).length;
    expect(faces((await talk("desktop", without([]))).root!)).toBe(0);
    expect(faces((await talk("desktop", without(["SendPlane"]))).root!)).toBe(2);
    expect(faces((await talk("phone", without(["SendPlane"]))).root!)).toBe(0);
  });
});

describe("a photo on its own is a message", () => {
  const filesNoWords = (path: string) => ({ all: [{ falsy: path }, FILES_ON] });

  it("the box's send has the field's own send's size and look: the airplane, solid white, 20 across on a 36 ink key", async () => {
    const k = boxSend({ kind: "refresh" });
    expect(label(k)).toBe("Send");
    expect(k.style).toMatchObject({ width: 36, height: 36, borderRadius: 18, backgroundColor: "#0a0a0a" });
    const { ICONS } = await import("../src/experience/bots/glyphs.js");
    const glyph = k.children![0]!;
    expect(glyph.props).toMatchObject({ d: ICONS.send, fill: "#ffffff", stroke: "#ffffff" });
    expect(glyph.style).toMatchObject({ width: 20, height: 20 });
  });

  it("Talk's \"/\" box: only with files and no words, sending the files; the mic and the voice key stand only with neither", async () => {
    const root = (await talk("phone", without(["VoiceRealtime"]))).root!;
    const box = boxOf(root);
    const holders = nodes(box).filter((n) => same(n.visibleIf, filesNoWords("draft.text")));
    expect(holders).toHaveLength(1);
    const key = byLabel(holders[0]!, "Send")[0]!;
    const sends = specs((key.on as Any).onPress).filter((a) => a.kind === "callEndpoint" && a.path === "/v1/botsapp/talk");
    expect(sends).toHaveLength(1);
    expect((sends[0]!.body as Any).attachments).toBe("$state.sentFiles");
    // The field shows its own arrow only for words (MentionField canSend); this one never stands while there are words.
    expect(JSON.stringify(holders[0]!.visibleIf)).toContain('{"falsy":"draft.text"}');
    // The keys: empty box, nothing on the message.
    const keys = nodes(box).find((n) => byLabel(n, MIC).length && isObj(n.visibleIf) && "all" in (n.visibleIf as Any))!;
    expect(keys.visibleIf).toEqual({ all: [{ falsy: "draft.text" }, { not: FILES_ON }] });
    expect(byLabel(keys, TALK_KEY)).toHaveLength(1);
    // Exactly one box send in the bar.
    expect(nodes(root).filter((n) => same(n.visibleIf, filesNoWords("draft.text")))).toHaveLength(1);
  });

  it("a bot's \"/\" chat: the same, on its own draft", () => {
    const bar = slashChat(ALL);
    const holder = nodes(bar).find((n) => same(n.visibleIf, filesNoWords("sayDraft.text")))!;
    expect(holder).toBeTruthy();
    const send = specs((byLabel(holder, "Send")[0]!.on as Any).onPress).find((a) => a.kind === "callEndpoint")!;
    expect(send.path).toBe("/v1/botsapp/bots/chat/plan");
    expect((send.body as Any).attachments).toBe("$state.sentFiles");
    const mic = nodes(bar).find((n) => byLabel(n, MIC).length && isObj(n.visibleIf) && "all" in (n.visibleIf as Any))!;
    expect(mic.visibleIf).toEqual({ all: [{ falsy: "sayDraft.text" }, { not: FILES_ON }] });
  });

  it("the plain boxes: one send, shown for words or files; it and the return key send the files with no words", async () => {
    const cases: Array<[string, Node, string, string]> = [
      ["Talk", (await talk("phone", without(["MentionField"]))).root!, "talk", "/v1/botsapp/talk"],
      ["a bot's chat", plainChat(ALL), "say", "/v1/botsapp/bots/chat/plan"],
    ];
    for (const [name, root, path, door] of cases) {
      const box = boxOf(root);
      const sends = byLabel(box, "Send");
      expect(sends, name).toHaveLength(1);
      expect(sends[0]!.visibleIf, name).toEqual({ any: [{ truthy: path }, FILES_ON] });
      const go = (sends[0]!.on as Any).onPress as Any;
      expect(go, name).toMatchObject({ kind: "condition", if: { all: [{ falsy: path }, FILES_ON] } });
      const raw = specs(go.then).find((a) => a.kind === "callEndpoint")!;
      expect(raw.path, name).toBe(door);
      expect((raw.body as Any).attachments, name).toBe("$state.sentFiles");
      // With words it is the send that asks for words first, as it always was.
      expect((go.else as Any).kind, name).toBe("condition");
      expect((go.else as Any).if, name).toEqual({ falsy: path });
      const field = nodes(box).find((n) => n.type === "TextField")!;
      expect((field.on as Any).onSubmit, name).toEqual(go);
      // The mic stands only with no words and no files.
      const mic = nodes(box).find((n) => byLabel(n, MIC).length && isObj(n.visibleIf) && "all" in (n.visibleIf as Any))!;
      expect(mic.visibleIf, name).toEqual({ all: [{ falsy: path }, { not: FILES_ON }] });
    }
  });
});

// ===================================================================== above the box

describe("above the box", () => {
  /** The upload chip (its finished line binds `sent.name`) and the old strip (a cross on each picture). */
  const chipOf = (root: Node) => nodes(root).filter((n) => (n.bind as Any | undefined)?.content === "sent.name");

  it("the phone: no chip and no strip any more, on every bar", async () => {
    for (const [name, root] of await phoneBars()) {
      expect(chipOf(root), name).toHaveLength(0);
      // Every cross that takes a file off is inside the box.
      const box = boxOf(root);
      expect(byLabel(root, REMOVE).length, name).toBe(byLabel(box, REMOVE).length);
    }
  });

  it("a window without BoxFiles: the chip and the strip with its own send, above the box, as they were", async () => {
    const root = (await talk("desktop", WINDOW)).root!;
    expect(chipOf(root)).toHaveLength(1);
    const chip = uploadChip(ATTACH, { wide: true });
    expect(nodes(root).some((n) => same(n, chip))).toBe(true);
    const strip = nodes(root).find((n) => same(n.visibleIf, FILES_ON) && byLabel(n, REMOVE).length === MOST)!;
    expect(strip).toBeTruthy();
    const shape = askFiles({ send: (byLabel(strip, "Send")[0]!.on as Any).onPress as never, desk: true });
    expect(strip).toEqual(shape);
    const bar = plainChat(WINDOW, "desktop");
    expect(nodes(bar).some((n) => same(n, chip))).toBe(true);
  });

  it("the voice strip and the row live together: the strip above the box, the row inside it", async () => {
    const root = (await talk("phone", without(["VoiceRealtime"]))).root!;
    const path = (hit: (n: Node) => boolean): number[] | null => {
      const walk = (n: Node, p: number[]): number[] | null => {
        if (hit(n)) return p;
        for (let i = 0; i < (n.children ?? []).length; i++) { const r = walk(n.children![i]!, [...p, i]); if (r) return r; }
        return null;
      };
      return walk(root, []);
    };
    const strip = path((n) => same(n.visibleIf, voiceOn));
    const box = path((n) => !!n.children?.[0] && isRow(n.children[0]!));
    expect(strip).toBeTruthy();
    expect(box).toBeTruthy();
    // One column holds both, the strip first. The box stands in a frame of its own there, last, under the creature that waits on it.
    const column = strip!.slice(0, -1), frame = box!.slice(0, column.length + 1);
    expect(frame.slice(0, -1)).toEqual(column);
    expect(strip!.at(-1)!).toBeLessThan(frame.at(-1)!);
    expect(box!.slice(0, -1)).toEqual(frame);
    const framed = frame.reduce((n, i) => n.children![i]!, root);
    expect(box!.at(-1)).toBe(framed.children!.length - 1);
  });
});

// ===================================================================== everybody else

describe("everybody else gets the tree they had", () => {
  it("a phone that cannot upload: Talk and a bot's chat are the same whether or not it scrolls sideways or pastes files", async () => {
    const noUp = ["FileUpload"];
    for (const p of [{}, { in: "plan" }]) {
      const base = await talk("phone", without(noUp), p);
      expect(await talk("phone", without([...noUp, "ScrollX", "PasteFiles"]), p)).toEqual(base);
    }
    const plainBase = await talk("phone", without([...noUp, "MentionField"]));
    expect(await talk("phone", without([...noUp, "MentionField", "ScrollX", "PasteFiles"]))).toEqual(plainBase);
    expect(plainChat(without([...noUp, "ScrollX", "PasteFiles"]))).toEqual(plainChat(without(noUp)));
    expect(slashChat(without([...noUp, "ScrollX", "PasteFiles"]))).toEqual(slashChat(without(noUp)));
  });

  it("a window without BoxFiles: the same tree whether or not it says it scrolls sideways", async () => {
    for (const p of [{}, { in: "plan" }]) {
      expect(await talk("desktop", WINDOW, p)).toEqual(await talk("desktop", without(["BoxFiles"]), p));
    }
    expect(plainChat(WINDOW, "desktop")).toEqual(plainChat(without(["BoxFiles"]), "desktop"));
    expect(slashChat(WINDOW, "desktop")).toEqual(slashChat(without(["BoxFiles"]), "desktop"));
  });

  it("a window with BoxFiles: the same tree whether or not it says it scrolls sideways (its row scrolls because of BoxFiles)", async () => {
    for (const p of [{}, { in: "plan" }]) expect(await talk("desktop", BOX_WINDOW, p)).toEqual(await talk("desktop", ALL, p));
    expect(plainChat(BOX_WINDOW, "desktop")).toEqual(plainChat(ALL, "desktop"));
  });

  it("Home's ask bar, the Ask screen and Xode's code screen: none of the new pieces, the strip above their box as before", async () => {
    const trees = [
      ["Home", await screen(SCREENS.home, "phone", ALL)],
      ["Home in the window", await screen(SCREENS.home, "desktop", ALL)],
      ["Ask", await screen(SCREENS.ask, "phone", ALL, { message: "hi" })],
      ["Xode", await screen(SCREENS.code, "phone", ALL, { project: "11111111-1111-4111-8111-111111111111" })],
    ] as const;
    for (const [name, s] of trees) {
      const json = JSON.stringify(s);
      expect(json, name).not.toContain(SIZES);
      expect(json, name).not.toContain("sentSizes");
      expect(rowsIn(s.root!), name).toHaveLength(0);
      expect(nodes(s.root!).some((n) => same(n.visibleIf, { all: [{ falsy: "ask" }, FILES_ON] })), name).toBe(false);
    }
    // Home's own ask bar still draws what is on the ask above it (askFiles, no send of its own).
    const home = (await screen(SCREENS.home, "phone", ALL)).root!;
    expect(byLabel(home, REMOVE)).toHaveLength(MOST);
    expect(nodes(home).some((n) => same(n, askFiles({ desk: false })))).toBe(true);
  });
});
