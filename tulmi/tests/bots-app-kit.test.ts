import { describe, expect, it } from "vitest";
import type { Node, SvgShape } from "../../shared/types/sdui.js";
import { blip, botAvatar, button, chips, deskPage, FACE, listCard, listRow, meter, page, percent, phonePage, usageMeter, whenWords, duration, segmented, statusMark, switchRow, shapes, text, timeline, title, C, botStage, dottedButton, liveWords, roamFor, ROAM, col, row, vanish, botCrowd, mentionField, voiceStop, tabBar } from "../src/experience/bots/kit.js";
import { tabGlyph, botsMark, botsGlyph } from "../src/experience/bots/glyphs.js";
import { ctxFor, sampleLive } from "./support/fixtures.js";
import { botLook } from "../src/experience/bots/palette.js";
import { lintTree as checkTree } from "./support/lint.js";

const shapesOf = (n: Node): SvgShape[] => (n.props?.shapes ?? []) as SvgShape[];

describe("the kit's text", () => {
  it("names a Geist face per weight and never sets a weight, so the phone does not fall back to the system font", () => {
    const t = text("Hi", { weight: 600, size: 15 });
    expect(t.style).toMatchObject({ fontFamily: FACE.semibold, fontWeight: "normal", fontSize: 15, margin: 0 });
    expect(text("x", { mono: true }).style?.fontFamily).toBe(FACE.mono);
    expect(title("Budget").style).toMatchObject({ fontSize: 26, fontFamily: FACE.bold, letterSpacing: -0.5 });
  });
  it("use and time read as people say them, and no money at all", () => {
    expect(percent(0.64)).toBe("64%");
    expect(percent(1.7)).toBe("100%");
    const IST = 330, now = Date.UTC(2026, 9, 28, 6, 0);
    expect(whenWords(Date.UTC(2026, 9, 29, 18, 30), now, IST)).toBe("Fri");
    expect(whenWords(Date.UTC(2026, 9, 29, 3, 30), now, IST)).toBe("Thu 9 am");
    expect(whenWords(Date.UTC(2026, 10, 7, 18, 30), now, IST)).toBe("Sun 8 Nov");
    const m = JSON.stringify(usageMeter("This stretch", 0.64, { resets: "Resets Thu 9 am" }));
    expect(m).toContain("64% used");
    expect(m).not.toMatch(/₹|paise/);
    expect(duration(45)).toBe("45 min");
    expect(duration(124)).toBe("2 h");
    expect(duration(80)).toBe("1 h 20 min");
  });
});

describe("status marks (STYLE.md)", () => {
  it("working breathes in the bot's colour; the others are ink shapes that do not move", () => {
    expect(shapesOf(statusMark("working", { color: "#4F7A3A" }))).toEqual([{ circle: [4, 4, 4], fill: "#4F7A3A", motion: "breathe" }]);
    expect(shapesOf(statusMark("needs"))[0]).toMatchObject({ fill: C.ink });
    expect(shapesOf(statusMark("done"))[0]).toMatchObject({ stroke: C.ink, strokeWidth: 1.5 });
    expect(shapesOf(statusMark("waiting"))[0]).toMatchObject({ dash: "1.7 1.7" });
    expect(shapesOf(statusMark("failed"))[0]!.d).toBe("M1 1l6 6M7 1L1 7");
    expect(shapesOf(statusMark("working", { color: "#4F7A3A", still: true }))[0]!.motion).toBeUndefined();
    expect(statusMark("needs").props?.accessibilityLabel).toBe("needs you");
  });
});

describe("the living tab icons", () => {
  const live = sampleLive().tab;
  // THE BOTS MARK IS NO LONGER A TAB'S ICON — there is no Bots tab (docs/talk-door.md) — but it still means "your
  // bots" and still lives, at the head of the page the "+" opens (screens/bots/botsStart.ts).
  it("the bots mark: a working bot's dot breathes in its colour, the rest are grey rings", () => {
    const rest = shapesOf(botsMark(live));
    expect(rest[0]).toMatchObject({ fill: "#4F7A3A", motion: "breathe" });
    expect(rest.slice(1).every((s) => s.stroke === "#8a8a8a" && !s.fill)).toBe(true);
    // Open, the four pop in 60 ms apart in their own colours.
    const open = shapesOf(shapes(botsGlyph(true, live)));
    expect(open.map((s) => s.fill)).toEqual(["#4F7A3A", "#A9573A", "#8F6A1F", "#3E6E8E"]);
    expect(open.map((s) => s.delayMs ?? 0)).toEqual([0, 60, 120, 180]);
    expect(open.every((s) => s.motion === "pop")).toBe(true);
  });
  it("Activities is an open book in lines only; the ribbon is the one filled shape and only when something needs you", () => {
    const calm = { ...live, needs: 0, workingColor: undefined };
    for (const active of [false, true]) {
      const book = shapesOf(tabGlyph("activity", active, calm));
      expect(book).toHaveLength(8);
      expect(book.every((s) => !s.fill && s.stroke === (active ? "#0a0a0a" : "#8a8a8a") && s.strokeWidth === 1.6 && s.linecap === "round" && s.linejoin === "round")).toBe(true);
      expect(book.some((s) => s.motion)).toBe(false);
    }
    // Needs you: one filled ink ribbon, ink even on a grey book, and it pops only on the tab you are on.
    const idle = shapesOf(tabGlyph("activity", false, { ...calm, needs: 2 }));
    const filled = idle.filter((s) => s.fill);
    expect(filled).toHaveLength(1);
    expect(filled[0]).toMatchObject({ fill: "#0a0a0a" });
    expect(filled[0]!.motion).toBeUndefined();
    expect(idle.filter((s) => !s.fill).every((s) => s.stroke === "#8a8a8a")).toBe(true);
    expect(shapesOf(tabGlyph("activity", true, { ...calm, needs: 2 })).find((s) => s.fill)!.motion).toBe("pop");
  });
  it("Activities: the working bot colours and breathes the middle line of the right page", () => {
    const g = shapesOf(tabGlyph("activity", false, { ...live, needs: 0 }));
    const lit = g.filter((s) => s.stroke === "#4F7A3A");
    expect(lit).toHaveLength(1);
    expect(lit[0]).toMatchObject({ d: "M14.2 12.9c1.2-.6 2.6-.9 4.2-.9", strokeWidth: 2, motion: "breathe" });
    expect(g.filter((s) => s.motion)).toHaveLength(1);
    expect(g.filter((s) => s.stroke === "#8a8a8a")).toHaveLength(7);
  });
  it("every Activities shape stays inside the 24 viewBox, with the ribbon and its V tail at their most", () => {
    const g = shapesOf(tabGlyph("activity", true, live));
    // Absolute and relative path commands, roughly: walk the pen and keep every point it lands on (curve control points too).
    const pts: Array<[number, number]> = [];
    for (const s of g) {
      let x = 0, y = 0;
      for (const m of s.d!.matchAll(/([MmCcLlHhVvZz])([^A-Za-z]*)/g)) {
        const c = m[1]!, n = (m[2]!.match(/-?\d*\.?\d+/g) ?? []).map(Number);
        const rel = c === c.toLowerCase();
        const cmd = c.toUpperCase();
        if (cmd === "H") { x = rel ? x + n[0]! : n[0]!; pts.push([x, y]); }
        else if (cmd === "V") { y = rel ? y + n[0]! : n[0]!; pts.push([x, y]); }
        else if (cmd === "L") {
          // Each pair of a run of lines starts where the last one ended.
          for (let i = 0; i + 1 < n.length; i += 2) { x = rel ? x + n[i]! : n[i]!; y = rel ? y + n[i + 1]! : n[i + 1]!; pts.push([x, y]); }
        } else if (cmd !== "Z") {
          for (let i = 0; i + 1 < n.length; i += 2) pts.push([rel ? x + n[i]! : n[i]!, rel ? y + n[i + 1]! : n[i + 1]!]);
          const k = n.length - 2;
          [x, y] = [rel ? x + n[k]! : n[k]!, rel ? y + n[k + 1]! : n[k + 1]!];
        }
      }
    }
    expect(pts.length).toBeGreaterThan(30);
    for (const [px, py] of pts) {
      expect(px).toBeGreaterThanOrEqual(0.8); expect(px).toBeLessThanOrEqual(23.2);
      expect(py).toBeGreaterThanOrEqual(0.8); expect(py).toBeLessThanOrEqual(23.2);
    }
    expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(22.6, 1);
  });
});

describe("the phone's tab bar: a floating pill of icons, no words", () => {
  const live = sampleLive();
  const walk = (n: Node, out: Node[] = []): Node[] => { out.push(n); (n.children ?? []).forEach((c) => walk(c, out)); return out; };
  const pill = (bar: Node): Node => bar.children![0]!;
  it("keeps the safe area, centres a white pill with a border and a shadow, and has no Text node", () => {
    const bar = tabBar("talk", live);
    expect(bar.type).toBe("SafeArea");
    expect(bar.props).toMatchObject({ edges: ["bottom"] });
    expect(bar.style).toMatchObject({ alignItems: "center", paddingBottom: 14 });
    expect(bar.style).not.toHaveProperty("borderTopWidth");
    expect(pill(bar).style).toMatchObject({
      borderRadius: 28, borderWidth: 1, borderColor: C.line, padding: 6, gap: 4, backgroundColor: "#ffffff", shadowOpacity: expect.any(Number), shadowRadius: expect.any(Number), elevation: expect.any(Number),
    });
    expect(walk(bar).some((n) => n.type === "Text")).toBe(false);
    const cells = pill(bar).children!;
    expect(cells.length).toBeGreaterThanOrEqual(2);
    expect(cells.every((c) => (c.style as { width: number }).width === 56 && (c.style as { height: number }).height === 48)).toBe(true);
    expect(cells.every((c) => (c.children![0]!.style as { width: number }).width === 28)).toBe(true);
  });
  it("labels every cell with its tab's title, and only the inactive ones navigate", () => {
    const bar = tabBar("activity", live);
    const cells = pill(bar).children!;
    const labels = cells.map((c) => c.props?.accessibilityLabel);
    expect(labels[0]).toBe("Xobe");
    expect(labels.at(-1)).toBe("Activities");
    cells.forEach((c, i) => {
      // The tab you are on does not go anywhere: tapped again it refreshes, felt (kit.ts TAB_AGAIN_NOW; TabAgain builds play its pull).
      if (labels[i] === "Activities") expect(c.on?.onPress).toEqual({ kind: "sequence", actions: [{ kind: "haptic", style: "light" }, { kind: "refresh" }] });
      else expect(c.on?.onPress).toMatchObject({ kind: "switchTab" });
    });
    expect(cells.find((c) => c.props?.accessibilityLabel === "Xobe")!.on!.onPress).toEqual({ kind: "switchTab", tabId: "talk" });
  });
});

describe("bots and controls", () => {
  it("a built-in's avatar is its Blip head on the surface grey; a person's own is its colour with a white icon", () => {
    const head = botAvatar(botLook("code"), 30);
    expect(head.style).toMatchObject({ width: 30, height: 30, borderRadius: 15, backgroundColor: C.surface });
    expect((head.children![0]!.props!.source as { url: string }).url).toMatch(/\/blip\/bots\/head-code\.png\?v=\d+$/);
    const own = botAvatar(botLook("gym-bot", "pine"), 30);
    // A person's own bot is neutral, whatever colour it was given: its Blip tells it apart.
    expect(own.style?.backgroundColor).toBe("#6E6E6E");
    expect(own.children![0]!.props).toMatchObject({ stroke: "#ffffff", d: expect.stringContaining("M6.5 8v8") });
  });
  it("Blip moves: each pose is its animated loop, as tall as asked and as wide as the loop", () => {
    const urlOf = (n: Node) => (n.children![0]!.props!.source as { url: string }).url;
    expect(urlOf(blip("hello", 140))).toMatch(/\/blip\/wave-l\.webp\?v=\d+$/);
    expect(urlOf(blip("listen", 120))).toMatch(/\/blip\/listen-s\.webp\?v=\d+$/);
    expect(urlOf(blip("think", 120))).toMatch(/\/blip\/think-s\.webp\?v=\d+$/);
    expect(urlOf(blip("needs", 84))).toMatch(/\/blip\/present-s\.webp\?v=\d+$/);
    expect(urlOf(blip("done", 120))).toMatch(/\/blip\/tada-s\.webp\?v=\d+$/);
    expect(urlOf(blip("done", 190))).toMatch(/\/blip\/tada-l\.webp\?v=\d+$/);
    expect(blip("think", 115).style).toMatchObject({ width: 106, height: 115 });
    expect(blip("hello", 159).style).toMatchObject({ width: 121, height: 159 });
  });
  it("buttons: the primary is the ink pill, a disabled one cannot be pressed", () => {
    const p = button("Go", { kind: "navigateBack" });
    expect(p.style).toMatchObject({ height: 54, borderRadius: 27, backgroundColor: C.ink });
    expect(p.on?.onPress).toEqual({ kind: "navigateBack" });
    expect(button("Go", { kind: "navigateBack" }, { kind: "secondary", size: "md" }).style).toMatchObject({ height: 44, borderWidth: 1, borderColor: C.outline });
    expect(button("Go", { kind: "navigateBack" }, { kind: "disabled" }).on).toBeUndefined();
  });
  it("chips and the segmented control follow their state path on both clients", () => {
    const seg = segmented([{ label: "Auto", value: "auto" }, { label: "Ask", value: "ask" }], "visuals");
    expect(seg.children![0]!.style!.backgroundColor).toEqual({ eq: ["visuals", "auto"], then: C.paper, else: "transparent" });
    expect(seg.children![1]!.on!.onPress).toEqual({ kind: "setState", path: "visuals", value: "ask" });
    const c = chips([{ label: "Hindi", value: "hi" }], "lang", { onChange: { kind: "refresh" } });
    expect(c.children![0]!.on!.onPress).toEqual({ kind: "sequence", actions: [{ kind: "setState", path: "lang", value: "hi" }, { kind: "refresh" }] });
  });
  it("a switch row toggles the whole row, then saves", () => {
    const r = switchRow("Show me the plan first", "planFirst", { onChange: { kind: "refresh" } });
    expect(r.on!.onPress).toEqual({ kind: "sequence", actions: [{ kind: "toggleState", path: "planFirst" }, { kind: "refresh" }] });
    expect(checkTree(listCard([r, listRow({ label: "Visuals", value: "Auto" })]))).toEqual([]);
  });
  it("a meter and a timeline", () => {
    const m = meter(420, 3000, { label: "This stretch", valueText: "14% used" });
    expect(m.children![1]!.children![0]!.style!.width).toBe("14.0%");
    const t = timeline([{ mark: "needs", title: "Nudj needs you" }, { mark: "working", color: "#4F7A3A", title: "Checkout redesign" }]);
    expect(t.children).toHaveLength(2);
    expect(checkTree(t)).toEqual([]);
  });
});

describe("the frames", () => {
  const live = sampleLive();
  it("a phone page: safe-area aware, dark status bar, a scrolling body, the tab bar last", () => {
    const s = phonePage(ctxFor("bots.x", "phone", live), { tab: "activity", body: [text("Hi")] });
    expect(s).toMatchObject({ hideChrome: true, look: "bots", screenId: "bots.x", cacheTtlSeconds: 1 });
    expect(s.root).toMatchObject({ type: "SafeArea", props: { edges: ["top"], barStyle: "dark-content" } });
    const kids = s.root!.children!;
    expect(kids[0]!.type).toBe("Screen");
    expect(kids.at(-1)).toMatchObject({ type: "SafeArea", props: { edges: ["bottom"], inset: "max" } });
    const tabs = kids.at(-1)!.children![0]!.children!;
    // TWO TABS — Talk and Activities — the same as the bootstrap sends (experience/bots/index.ts botsNav): a bar
    // whose order differs from the shell's is a bar that lies about where you are. The one you are on has no action.
    expect(tabs.map((t) => t.on?.onPress ?? null)).toEqual([{ kind: "switchTab", tabId: "talk" }, { kind: "sequence", actions: [{ kind: "haptic", style: "light" }, { kind: "refresh" }] }]);
    expect(checkTree(s.root!)).toEqual([]);
  });
  it("a phone page's footer (the ask bar, a composer) stays above the keyboard; the window has none to clear", () => {
    const field: Node = { type: "TextField", id: "ask", bind: { value: "ask" } };
    const phone = phonePage(ctxFor("bots.x", "phone", live), { tab: "bots", body: [text("Hi")], footer: [field] });
    const footer = phone.root!.children!.find((c) => c.children?.includes(field))!;
    expect(footer).toMatchObject({ type: "Stack", props: { keyboard: "above" } });
    expect(phone.root!.children!.at(-1)).toMatchObject({ type: "SafeArea", props: { edges: ["bottom"] } });
    expect(checkTree(phone.root!)).toEqual([]);
    const desk = deskPage(ctxFor("bots.x", "desktop", live), { tab: "bots", body: [text("Hi")], footer: [field] });
    expect(JSON.stringify(desk)).not.toContain('"keyboard"');
  });
  it("a pushed phone page has a back bar and no tab bar", () => {
    const s = phonePage(ctxFor("bots.x", "phone", live), { back: true, backTitle: "Budget", body: [text("Hi")] });
    expect(JSON.stringify(s)).toContain('"kind":"navigateBack"');
    expect(s.root!.children!.some((c) => c.props?.edges && (c.props.edges as string[]).includes("bottom"))).toBe(false);
  });
  it("a window page: the sidebar (the two tabs, the desk's pages) and a main column", () => {
    const s = deskPage(ctxFor("bots.x", "desktop", live), { tab: "activity", body: [text("Hi")] });
    const [side, main] = s.root!.children!;
    // 240 in a wide window, narrowing to a strip of its icons in a narrow one (kit.ts DESK_SIDE).
    expect(side!.style).toMatchObject({ width: "clamp(64px, 50vw - 210px, 240px)", borderRightWidth: 1 });
    const words = JSON.stringify(side);
    // Two tabs now (docs/talk-door.md), and no "Your bots" list (Dec 20), as on the phone: the bots are reached through Xobe.
    for (const w of ["Xobe", "Activities", "Today", "Notes", "Settings"]) expect(words).toContain(w);
    for (const w of ["Your bots", "Make a bot", "Xode", "Gym bot"]) expect(words).not.toContain(w);
    // Settings is the Bots app's own card (screens/you/settingsCard.ts), not the old desk page.
    expect(words).toContain('"screenId":"bots.settings"');
    expect(main!.style).toMatchObject({ overflowY: "auto", flexGrow: 1 });
    expect(checkTree(s.root!)).toEqual([]);
    // Without the desk's pages there is no Today, and Settings is the same card.
    const plain = JSON.stringify(deskPage(ctxFor("bots.x", "desktop", live, { desk: { pages: false, notes: false } }), { body: [] }).root);
    expect(plain).not.toContain('"screenId":"bots.notes"');
    expect(plain).toContain('"screenId":"bots.settings"');
  });
  it("page() picks the frame by the client", () => {
    expect(page(ctxFor("bots.x", "phone", live), { body: [] }).root!.type).toBe("SafeArea");
    expect(page(ctxFor("bots.x", "desktop", live), { body: [] }).root!.type).toBe("Stack");
  });
});

describe("the new Spaces' blocks (sdui 3i)", () => {
  const live = sampleLive();
  const NEW = new Set(["BotsKit", "BotsMotion", "BotMoments", "BotStage", "BotCrowd", "Vanish", "MentionField", "LiveWords", "VoiceLive", "DoubleTap", "KitExtras", "DeskTalkTo"]);
  const props = { life: "t", kind: "custom" as const, color: C.ink, size: 26, height: 176, label: "Him" };

  it("a stage's press is on him, so his thought may hold buttons; any other pressable may not", () => {
    const go = { kind: "navigateBack" } as const;
    expect(checkTree(botStage(props, [button("Send", go, { size: "md" })], { onPress: go }))).toEqual([]);
    expect(checkTree(col([button("Send", go, { size: "md" })], {}, go))).toEqual(["a pressable inside a pressable (Stack)"]);
    // Inside something pressable, a stage is still a pressable inside a pressable.
    expect(checkTree(col([botStage(props, [], { onPress: go })], {}, go))).toEqual(["a pressable inside a pressable (BotStage)"]);
    // Only the actions given are bound.
    expect(botStage(props, [], { onPress: go, onDoubleTap: undefined }).on).toEqual({ onPress: go });
    expect(botStage(props, []).on).toBeUndefined();
    for (const n of [vanish({ key: "k", goneWhen: { truthy: "x" } }, []), botCrowd({ life: "c", bots: [], size: 22, label: "Bots" }, []), liveWords(),
      mentionField({ life: "m", placeholder: "Write", draftPath: "d", people: [], bots: [], thingsPath: "/x/:bot", words: { people: "P", bots: "B", empty: "E" } }, voiceStop())]) {
      expect(checkTree(n), n.type).toEqual([]);
    }
  });

  it("the dotted button: a 2 px dotted ink edge, no fill; live words' defaults", () => {
    const b = dottedButton("Create", { kind: "navigateBack" });
    expect(b.style).toMatchObject({ borderWidth: 2, borderStyle: "dotted", borderColor: C.ink, borderRadius: 18, height: 44 });
    expect(b.style?.backgroundColor).toBeUndefined();
    expect(b.props?.accessibilityLabel).toBe("Create");
    expect(dottedButton("Create", { kind: "navigateBack" }, { size: "lg" }).style).toMatchObject({ height: 48 });
    expect(liveWords().props).toEqual({ size: 16, lineHeight: 22, fontFamily: FACE.regular, color: C.ink, freshColor: "#b5b5b5", settleMs: 600 });
  });

  it("he roams only with the moments this build plays", () => {
    const plays = roamFor(ctxFor("bots.x", "phone", live, { can: NEW }));
    expect(plays.moments.length).toBeGreaterThan(0);
    for (const m of plays.moments) expect(ROAM.moments).toContain(m);
    expect(roamFor(ctxFor("bots.x", "phone", live, { can: new Set(["BotsKit"]) })).moments).toEqual([]);
  });

  it("a dock is the phone's footer and the window's foot, outside what scrolls; startAtEnd and talkTo only where they are drawn", () => {
    const stage = botStage(props, []);
    const talkTo = { voice: { kind: "voiceLive" as const, mode: "once" as const, statePath: "voice", into: "heard", onHeard: { kind: "refresh" as const } } };
    const phone = page(ctxFor("bots.x", "phone", live, { can: NEW }), { body: [text("Hi")], dock: [stage], startAtEnd: true, talkTo });
    const footer = phone.root!.children!.find((c) => c.children?.includes(stage))!;
    expect(footer.props).toEqual({ keyboard: "above" });
    expect(phone.root!.children!.find((c) => c.type === "Screen")!.props).toMatchObject({ startAtEnd: true });
    // The phone has no one key.
    expect(phone.talkTo).toBeUndefined();
    const desk = page(ctxFor("bots.x", "desktop", live, { can: NEW }), { body: [text("Hi")], dock: [stage], startAtEnd: true, talkTo });
    expect(desk.talkTo).toEqual(talkTo);
    const [, column] = desk.root!.children!;
    const [scrolling, foot] = column!.children!;
    expect(scrolling!.style).toMatchObject({ overflowY: "auto", minHeight: 0 });
    expect(scrolling!.props).toEqual({ startAtEnd: true });
    expect(JSON.stringify(foot)).toContain('"type":"BotStage"');
    expect(JSON.stringify(scrolling)).not.toContain('"type":"BotStage"');
    expect(checkTree(desk.root!)).toEqual([]);
    // A build without KitExtras or DeskTalkTo is sent neither.
    const old = page(ctxFor("bots.x", "desktop", live, { can: new Set(["BotsKit"]) }), { body: [text("Hi")], startAtEnd: true, talkTo });
    expect(JSON.stringify(old)).not.toMatch(/startAtEnd|talkTo/);
  });

  it("a chat over its box in the window hangs from its end; any other page starts at its top", () => {
    const parts = (o: Parameters<typeof page>[1]) => {
      const column = page(ctxFor("bots.x", "desktop", live, { can: NEW }), o).root!.children![1]!;
      const main = o.pinned ? column.children!.at(-1)! : column;
      const scrolling = o.dock ? main.children![0]! : main;
      return { column, main, scrolling, inner: scrolling.children![0]! };
    };
    const box = text("The box"), head = text("The head");
    // Newest at the end and held there by the layout: a scroll starts at the end of a reversed column.
    const chat = parts({ body: [text("Hi")], dock: [box], startAtEnd: true });
    expect(chat.scrolling.style).toMatchObject({ overflowY: "auto", minHeight: 0, flexDirection: "column-reverse" });
    // Never squeezed: what stuck out under it would be past the end, where nothing scrolls.
    expect(chat.inner.style).toMatchObject({ flexGrow: 1, flexShrink: 0 });
    expect(JSON.stringify(chat.scrolling)).not.toContain("The box");
    // Under a head that takes room, the two share what is left of the window: at its whole height the box went off its foot.
    const headed = parts({ body: [text("Hi")], dock: [box], startAtEnd: true, pinned: [head] });
    expect(headed.main.style).toMatchObject({ height: "100%", minHeight: 0, flexShrink: 1 });
    expect(chat.main.style).not.toHaveProperty("minHeight");
    // As tall as the window, however short, so the box is never under its foot; and the window is told when an answer is on its way.
    const rootOf = (o: Parameters<typeof page>[1]) => page(ctxFor("bots.x", "desktop", live, { can: NEW }), o).root!;
    expect(rootOf({ body: [text("Hi")], dock: [box] }).style).toMatchObject({ height: "100%", minHeight: 0 });
    expect(rootOf({ body: [text("Hi")] }).style).toMatchObject({ minHeight: 600 });
    expect(parts({ body: [text("Hi")], dock: [box], startAtEnd: true, holdEndWhile: "asking" }).scrolling.props).toMatchObject({ startAtEnd: true, holdEndWhile: "asking" });
    // Not a chat (nothing at its end to open at), or no box under it: from the top, as before.
    for (const o of [{ body: [text("Hi")], dock: [box] }, { body: [text("Hi")], startAtEnd: true }, { body: [text("Hi")], footer: [box] }]) {
      const p = parts(o);
      expect(p.scrolling.style).toMatchObject({ overflowY: "auto" });
      expect(p.scrolling.style).not.toHaveProperty("flexDirection", "column-reverse");
      expect(p.inner.style).not.toHaveProperty("flexShrink");
    }
  });

  it("a screen's wrap goes around whatever page it draws, with its state", () => {
    const ctx = { ...ctxFor("bots.x", "phone", live), wrap: { body: (b: Node[]) => [row([text("Tabs")]), ...b], state: { workTab: "mine" } } };
    const s = page(ctx, { body: [text("Mine")], state: { x: 1 } });
    expect(JSON.stringify(s.root)).toMatch(/Tabs.*Mine/);
    expect(s.state).toMatchObject({ workTab: "mine", x: 1 });
  });
});

describe("the window at any size", () => {
  it("columns of content side by side may stack; a pair of buttons is left as it is", async () => {
    const { stackWhenNarrow, col: c, row: r, text: t } = await import("../src/experience/bots/kit.js");
    const many = (k: string) => c(Array.from({ length: 9 }, (_, i) => t(k + i)), { flexGrow: 1, flexBasis: 0 });
    const two = stackWhenNarrow(r([many("a"), many("b")]));
    expect(two.style).toMatchObject({ flexWrap: "wrap" });
    expect(two.children!.map((x) => x.style?.flexBasis)).toEqual(["260px", "260px"]);
    const buttons = r([c([t("Yes")], { flexGrow: 1, flexBasis: 0 }), c([t("No")], { flexGrow: 1, flexBasis: 0 })]);
    expect(stackWhenNarrow(buttons)).toEqual(buttons);
  });
});
