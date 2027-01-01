/**
 * COPY AND PASTE IN A CHAT (experience/bots/copy.ts, docs/copy-paste.md):
 *
 *   words    the person's and a bot's: selectable where the build says TextSelect; a phone that cannot select gets a long press
 *            that copies the whole message; every answer carries Copy (its words without the markdown marks), on every build
 *   picture  a long press puts it on the clipboard (copyImage, CopyImage); an older phone gets the share sheet (MediaSave)
 *   paste    a box takes a pasted picture (onPasteFiles, PasteFiles) only where the build says it can AND the server takes files;
 *            the insert card's Paste puts a picture on the ask, and the clipboard's words when there is none
 *   nothing new to a build that did not say it can: its tree is the one it always had
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true";
  process.env.MEDIA_INGEST = "true"; });

const copy = await import("../src/experience/bots/copy.js");
const { askBar, insertCard, INSERT_PATHS } = await import("../src/experience/bots/ask.js");
const { bubble, botTurn, answerShare, chatBar } = await import("../src/experience/bots/screens/bots/parts.js");
const { mine, theirs, reportable } = await import("../src/experience/bots/screens/codeWork/parts.js");
const { taskBar } = await import("../src/experience/bots/screens/code/parts.js");
const { ctxFor, sampleLive } = await import("./support/fixtures.js");
const { walk } = await import("./support/lint.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TEXT_SELECT_CAPABILITY, COPY_IMAGE_CAPABILITY, PASTE_FILES_CAPABILITY, MEDIA_SAVE_CAPABILITY } = await import("../../shared/types/sdui.js");

type Ctx = ReturnType<typeof ctxFor>;
const BASE = ["BotsKit", "BotsMotion", "BotMoments", "BotStage", "MentionField", "KitExtras", "FileUpload"];
const NEW = [...BASE, TEXT_SELECT_CAPABILITY, COPY_IMAGE_CAPABILITY, PASTE_FILES_CAPABILITY, MEDIA_SAVE_CAPABILITY];
const ctx = (client: "phone" | "desktop" = "phone", can: string[] = NEW): Ctx => ctxFor(SCREENS.home, client, sampleLive(), { can: new Set(can) });
const PIC = "https://files.x0bot.com/u/aanya/p1.webp?sig=abc";
const turn = (text: string) => ({ id: "t2", role: "bot" as const, text, at: Date.now(), opens: [], approvals: [], paise: 0 });

describe("the words, as a person would paste them", () => {
  it("lose an answer's markdown marks and keep its lines", () => {
    expect(copy.plainWords("# Goa\n\n**Mid-December** is the `cheapest` week.\n\n\n\n- Flights\n- __Stays__")).toBe(
      "Goa\n\nMid-December is the cheapest week.\n\n- Flights\n- Stays");
    expect(copy.plainWords("")).toBe("");
  });
  it("go on the clipboard with each client's own action", () => {
    expect(copy.copyWords(ctx("desktop"), "hi")).toEqual({ kind: "copyText", text: "hi", message: "Copied" });
    expect(copy.copyWords(ctx("phone"), "hi")).toEqual({ kind: "copyToClipboard", text: "hi", toastMessage: "Copied" });
  });
});

describe("the person's own words", () => {
  it("are selectable on a build that says it can, with no long press on top", () => {
    const ns = walk(bubble(ctx(), "What's on tomorrow?"));
    expect(ns.find((n) => n.type === "Text")?.props?.selectable).toBe(true);
    expect(ns.some((n) => n.on?.onLongPress)).toBe(false);
  });
  it("on a phone that cannot select, a long press on the bubble copies the whole message", () => {
    const ns = walk(bubble(ctx("phone", BASE), "What's on tomorrow?"));
    expect(ns.find((n) => n.type === "Text")?.props?.selectable).toBeUndefined();
    expect(ns.find((n) => n.on?.onLongPress)?.on?.onLongPress).toEqual({ kind: "copyToClipboard", text: "What's on tomorrow?", toastMessage: "Copied" });
  });
  it("the window selects words without being asked: never a long press there", () => {
    expect(walk(bubble(ctx("desktop", BASE), "hi")).some((n) => n.on?.onLongPress)).toBe(false);
  });
  it("in Xode's chat too", () => {
    const ns = walk(mine("Fix the cart rounding", 15, ctx("phone", BASE)));
    expect(ns.find((n) => n.on?.onLongPress)?.on?.onLongPress).toMatchObject({ kind: "copyToClipboard", text: "Fix the cart rounding" });
    expect(walk(mine("Fix it", 15, ctx())).find((n) => n.type === "Text")?.props?.selectable).toBe(true);
    // Without a ctx (a caller that does not know the build), exactly as it was.
    expect(JSON.stringify(mine("Fix it"))).not.toContain("selectable");
  });
});

describe("a bot's answer", () => {
  const look = { color: "#8F6A1F", icon: "plan" as const };
  it("has every line selectable on a build that says it can", () => {
    const texts = walk(botTurn(ctx(), look, turn("Three things.\n\nOne needs leaving early."))).filter((n) => n.type === "Text");
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.every((n) => n.props?.selectable === true)).toBe(true);
    const old = walk(botTurn(ctx("phone", BASE), look, turn("Three things."))).filter((n) => n.type === "Text");
    expect(old.some((n) => n.props?.selectable)).toBe(false);
  });
  it("carries Copy first under it, its words without the marks, on every build", () => {
    for (const c of [ctx(), ctx("phone", BASE), ctx("desktop")]) {
      const row = answerShare(c, "travel", turn("**Mid-December** is the cheapest week."), "Travel");
      const first = walk(row).find((n) => n.on?.onPress);
      expect(JSON.stringify(first)).toContain("Copy");
      expect(first?.on?.onPress).toEqual(copy.copyWords(c, "Mid-December is the cheapest week."));
    }
  });
  it("a turn with no words (a job's card) has nothing to copy", () => {
    expect(JSON.stringify(answerShare(ctx(), "code", turn(""), "Xode"))).not.toContain('"Copy"');
  });
  it("Xode's answer: selectable lines, and Copy beside Report", () => {
    const c = ctx();
    expect(walk(theirs("It rounds **down**.\n\n```\nMath.floor(x)\n```", { ctx: c })).filter((n) => n.type === "Text").every((n) => n.props?.selectable)).toBe(true);
    const under = walk(reportable(theirs("It rounds **down**.", { ctx: c }), "It rounds **down**.", c));
    expect(under.find((n) => n.on?.onPress && JSON.stringify(n).includes("Copy"))?.on?.onPress).toEqual(copy.copyWords(c, "It rounds down."));
    expect(JSON.stringify(reportable(theirs("x"), "x"))).not.toContain('"Copy"');
  });
});

describe("a picture", () => {
  it("is copied itself on a build that says it can", () => {
    expect(copy.copyPictureAction(ctx(), PIC)).toEqual({ kind: "copyImage", url: PIC, message: "Picture copied" });
  });
  it("on an older phone that saves media, the share sheet with it in (its Copy does the same), named for what it is", () => {
    expect(copy.copyPictureAction(ctx("phone", [...BASE, MEDIA_SAVE_CAPABILITY]), PIC, "Riya's mehendi.jpg")).toEqual({
      kind: "download", url: PIC, filename: "Riyas mehendi.webp", then: "files",
    });
  });
  it("nothing where the build can do neither, nothing in the window (its own right-click copies), nothing but https", () => {
    expect(copy.copyPictureAction(ctx("phone", BASE), PIC)).toBeUndefined();
    expect(copy.copyPictureAction(ctx("desktop", NEW), PIC)).toBeUndefined();
    expect(copy.copyPictureAction(ctx(), "http://files.x0bot.com/p.png")).toBeUndefined();
    const pic = { type: "Image", props: { source: { url: PIC } } };
    expect(copy.copyablePicture(ctx("phone", BASE), pic, PIC)).toBe(pic);
    expect(copy.copyablePicture(ctx(), pic, PIC).on?.onLongPress).toMatchObject({ kind: "copyImage" });
  });
});

describe("a picture pasted into the box", () => {
  const pasteOf = (ns: ReturnType<typeof walk>) => ns.find((n) => n.on?.onPasteFiles)?.on?.onPasteFiles as Record<string, unknown> | undefined;
  it("the ask bar takes it, into the same lists an inserted photo goes to", () => {
    const p = pasteOf(walk(askBar("phone", { ctx: ctx() })));
    expect(p).toMatchObject({ kind: "uploadFile", pick: "clipboard", path: "/v1/files" });
    expect(JSON.stringify(p)).toContain(`"path":"${INSERT_PATHS.attach}"`);
    expect(JSON.stringify(p)).toContain(`"path":"${INSERT_PATHS.shots}"`);
  });
  it("a bot's chat bar and Xode's box take it too", () => {
    expect(pasteOf(walk(chatBar(ctx(), "plan", "Nudj")))).toMatchObject({ kind: "uploadFile", pick: "clipboard" });
    expect(pasteOf(walk(taskBar(ctx(), { projectId: "p1" })))).toMatchObject({ kind: "uploadFile", pick: "clipboard" });
  });
  it("a bot's chat bar with \"/\" commands takes it too, on the field that knows \"/\"", () => {
    const c = ctx("phone", [...NEW, "MentionCommands"]);
    const ns = walk(chatBar(c, "chamen", "Chamen", undefined, undefined, { commands: [{ name: "tarot", line: "Read through the tarot" }] }));
    const words = ns.find((n) => n.type === "MentionField");
    expect(words?.props?.commands).toBeTruthy();
    expect(words?.on?.onPasteFiles).toMatchObject({ kind: "uploadFile", pick: "clipboard" });
    expect(words?.on?.onSubmit).toBeTruthy();
  });
  it("only where the build says it can, and only where the server takes files", () => {
    expect(pasteOf(walk(askBar("phone", { ctx: ctx("phone", NEW.filter((c) => c !== PASTE_FILES_CAPABILITY)) })))).toBeUndefined();
    expect(pasteOf(walk(chatBar(ctx("phone", NEW.filter((c) => c !== "FileUpload")), "plan", "Nudj")))).toBeUndefined();
  });
  it("the insert card's Paste, on the window: a picture on the clipboard goes on the ask, else the clipboard's words go in the box", () => {
    const paste = (c: Ctx) => walk({ type: "Stack", children: insertCard(c, "ask") }).find((n) => JSON.stringify(n.children ?? []).includes('"Paste"') && n.on?.onPress)?.on?.onPress;
    const now = paste(ctx("desktop")) as Record<string, unknown>;
    expect(now).toMatchObject({ kind: "uploadFile", pick: "clipboard" });
    expect(JSON.stringify(now.onCancel)).toContain('"kind":"readClipboard"');
    expect(JSON.stringify(now.onCancel)).toContain('"assignTo":"ask"');
    // A build that cannot: the words, as before.
    expect(JSON.stringify(paste(ctx("desktop", NEW.filter((c) => c !== PASTE_FILES_CAPABILITY))))).toContain('"kind":"readClipboard"');
    expect(JSON.stringify(paste(ctx("desktop", NEW.filter((c) => c !== PASTE_FILES_CAPABILITY))))).not.toContain("uploadFile");
  });
});
