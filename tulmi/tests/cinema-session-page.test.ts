/**
 * A SESSION'S SCREEN (screens/bots/cinemaSession.ts): the talk, what it made drawn where it happened, the dotted line where it was
 * picked up again, and the card the bot proposed. Drawn by the shipped app (the linter), on the phone and in the window.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");

const DRAWS = ["BotsKit", "BotsMotion", "BotBuddy", "BotMoments"];
const DAY = 86_400_000;
const T0 = 1_800_000_000_000;
/** Actions nest (a sequence, a condition, what happens after a call): every one of them, flattened. */
const flat = (a: unknown): unknown[] => {
  if (!a || typeof a !== "object") return [];
  const x = a as { actions?: unknown[]; then?: unknown; else?: unknown; ok?: unknown; fail?: unknown };
  return [x, ...(x.actions ?? []).flatMap(flat), ...flat(x.then), ...flat(x.else), ...flat(x.ok), ...flat(x.fail)];
};

const turn = (id: string, role: "me" | "bot", text: string, at: number) => ({ id, role, text, at, opens: [], approvals: [], paise: 0 });

const VIEW = (over: Record<string, unknown> = {}) => ({
  session: { id: "s1", bot: "cinema", title: "a short one for reels", startedAt: T0, touchedAt: T0 + 18 * DAY },
  turns: [
    turn("t1", "me", "something for my chai stall", T0),
    turn("t2", "bot", "Is it for a feed, or a screen?", T0 + 4000),
    turn("t3", "me", "reels, the first rain", T0 + 18 * DAY),
  ],
  ...over,
});

async function build(o: { client?: "phone" | "desktop"; view?: unknown; scenes?: unknown } = {}) {
  const client = o.client ?? "phone";
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }],
    api: { "GET /v1/botsapp/bots/session/s1": o.view ?? VIEW(), ...(o.scenes ? { "GET /v1/cinema/scenes": o.scenes } : {}) },
  });
  const built = await buildBotsScreen({
    screenId: "bots.session", client, params: { s: "s1" }, tzOffsetMinutes: IST,
    user: { id: "u1", name: "Aanya" }, can: new Set(DRAWS), desk: { pages: false, notes: false },
  }, deps);
  const nodes = walk(built.root as Node);
  /** What the card shows for one kind: the nodes not hidden behind another kind's `sp_kind` (the card holds the neighbour too, hidden). */
  const shown = (kind: string): Node[] => {
    const out: Node[] = [];
    const go = (n: Node) => {
      const v = (n as { visibleIf?: { eq?: [string, unknown] } }).visibleIf;
      if (v?.eq?.[0] === "sp_kind" && v.eq[1] !== kind) return;
      out.push(n);
      for (const c of (n.children ?? []) as Node[]) go(c);
    };
    go(built.root as Node);
    return out;
  };
  const textsOf = (ns: Node[]) => ns.filter((n) => n.type === "Text").map((n) => String((n.props as { content?: unknown })?.content ?? ""));
  const pathsOf = (ns: Node[]) => ns.flatMap((n) => Object.values((n.on ?? {}) as Record<string, unknown>)).flatMap(flat)
    .filter((a) => (a as { kind?: string }).kind === "callEndpoint")
    .map((a) => `${(a as { method: string }).method} ${(a as { path: string }).path}`);
  return {
    shown, textsOf, pathsOf, state: (built as { state?: Record<string, unknown> }).state,
    nodes, lint: lintTree(built.root as Node, client),
    texts: nodes.filter((n) => n.type === "Text").map((n) => String((n.props as { content?: unknown })?.content ?? "")),
    paths: nodes.flatMap((n) => Object.values((n.on ?? {}) as Record<string, unknown>)).flatMap(flat)
      .filter((a) => (a as { kind?: string }).kind === "callEndpoint")
      .map((a) => `${(a as { method: string }).method} ${(a as { path: string }).path}`),
  };
}

for (const client of ["phone", "desktop"] as const) {
  describe(`a session on the ${client}`, () => {
    it("draws the talk, and a dotted line where it was picked up again", async () => {
      const p = await build({ client });
      expect(p.lint).toEqual([]);
      expect(p.texts).toContain("something for my chai stall");
      expect(p.texts).toContain("Is it for a feed, or a screen?");
      // Eighteen days between the second turn and the third: one break, and only one.
      expect(p.texts.filter((t) => t.startsWith("picked up again"))).toHaveLength(1);
      expect(p.paths).toContain("POST /v1/botsapp/bots/chat/cinema");
    });

    it("draws no break in a conversation that never stopped", async () => {
      const view = VIEW({ turns: [turn("t1", "me", "hello", T0), turn("t2", "bot", "Hello.", T0 + 9000)] });
      const p = await build({ client, view });
      expect(p.lint).toEqual([]);
      expect(p.texts.some((t) => t.startsWith("picked up again"))).toBe(false);
    });

    it("draws the film it made, as it stands, in the talk", async () => {
      const view = VIEW({
        made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai in the Rain", status: "rendering", hold: null, aspect: "4:5", seconds: 24, shots: 4, done: 2 }],
      });
      const p = await build({ client, view });
      expect(p.lint).toEqual([]);
      expect(p.texts).toContain("Chai in the Rain");
      expect(p.texts).toContain("Filming: 2 of 4 shots done");
      expect(p.texts).toContain("Open it");
      // Filming needs nothing from the person, so it asks for nothing.
      expect(p.texts).not.toContain("Film it");
    });

    it("puts the one thing to do on a film that waits", async () => {
      const script = VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "script", hold: null, aspect: "9:16", seconds: 24, shots: 4, done: 0 }] });
      const a = await build({ client, view: script });
      expect(a.texts).toContain("Make the storyboard");
      expect(a.paths).toContain("POST /v1/cinema/films/f1/approve-script");

      const board = VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "board", hold: null, aspect: "9:16", seconds: 24, shots: 4, done: 0 }] });
      const b = await build({ client, view: board });
      expect(b.texts).toContain("Film it");
      expect(b.paths).toContain("POST /v1/cinema/films/f1/approve-board");

      const done = VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "done", hold: null, aspect: "9:16", seconds: 24, shots: 4, done: 4, film: "/v1/cinema/media/u/u1/cinema/films/f1/film.mp4?exp=1&sig=x" }] });
      const c = await build({ client, view: done });
      expect(c.texts).toContain("Watch");
    });

    it("puts him to work in the frame, in the shape the film is being made in", async () => {
      const stage = (p: Awaited<ReturnType<typeof build>>) => p.nodes.find((n) => n.type === "BotBuddy")?.props as
        { moment?: string; width?: number; height?: number; size?: number } | undefined;

      const filming = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "rendering", hold: null, aspect: "16:9", seconds: 24, shots: 4, done: 2 }] }) });
      const s = stage(filming)!;
      // Four shots is a proper unit; one shot is a camera and a light.
      expect(s.moment).toBe("c.shoot.big");
      // The frame is the film's own shape, and a full unit is given a wider room, which is the same as drawing him smaller.
      expect(s.width! / s.height!).toBeCloseTo(16 / 9, 1);
      expect(s.width! / s.size!).toBeGreaterThan(4.0);
      expect(s.width! / s.size!).toBeLessThan(4.9);

      const tall = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "writing", hold: null, aspect: "9:16", seconds: 24, shots: 0, done: 0 }] }) });
      const t = stage(tall)!;
      expect(t.moment).toBe("c.script");
      expect(t.width! / t.height!).toBeCloseTo(9 / 16, 1);
      expect(t.width! / t.size!).toBeGreaterThan(3.2);
      expect(t.width! / t.size!).toBeLessThan(4.0);

      for (const [status, moment] of [["boarding", "c.board"], ["board", "c.board"], ["cutting", "c.cut.big"]] as const) {
        const p = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status, hold: null, aspect: "1:1", seconds: 24, shots: 4, done: 0 }] }) });
        expect(stage(p)?.moment).toBe(moment);
      }
      // One shot: the small unit, and the same one at both ends so the crew that walked on is the crew that walks off.
      for (const [status, moment] of [["rendering", "c.shoot"], ["cutting", "c.cut"]] as const) {
        const p = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status, hold: null, aspect: "1:1", seconds: 8, shots: 1, done: 0 }] }) });
        expect(stage(p)?.moment).toBe(moment);
      }
      // The room the recipe is drawn for, and nothing else, decides how big he is.
      const small = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "rendering", hold: null, aspect: "16:9", seconds: 8, shots: 1, done: 0 }] }) });
      expect(stage(small)!.size!).toBeGreaterThan(s.size!);
      // Waiting on the person for money or a look is not the set at all: he is holding the shot.
      const held = await build({ client, view: VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "rendering", hold: "budget", aspect: "1:1", seconds: 24, shots: 4, done: 2 }] }) });
      expect(stage(held)?.moment).toBe("c.frame");
    });

    it("stops the making and shows the film once there is one to watch", async () => {
      const done = VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "done", hold: null, aspect: "16:9", seconds: 24, shots: 4, done: 4, poster: "/v1/cinema/media/p.jpg?exp=1&sig=x", film: "/v1/cinema/media/f.mp4?exp=1&sig=x" }] });
      const p = await build({ client, view: done });
      expect(p.lint).toEqual([]);
      expect(p.nodes.some((n) => n.type === "BotBuddy")).toBe(false);
      expect(p.nodes.some((n) => n.type === "Image")).toBe(true);
      expect(p.texts).toContain("Watch");
      expect(p.texts).toContain("Save it");
    });

    it("draws the frame alone for a build that draws no bot", async () => {
      const deps = fakeDeps({
        bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }],
        api: { "GET /v1/botsapp/bots/session/s1": VIEW({ made: [{ kind: "film", id: "f1", at: T0 + 5000, title: "Chai", status: "rendering", hold: null, aspect: "16:9", seconds: 24, shots: 4, done: 2 }] }) },
      });
      const built = await buildBotsScreen({
        screenId: "bots.session", client, params: { s: "s1" }, tzOffsetMinutes: IST,
        user: { id: "u1", name: "Aanya" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false },
      }, deps);
      const nodes = walk(built.root as Node);
      expect(lintTree(built.root as Node, client)).toEqual([]);
      expect(nodes.some((n) => n.type === "BotBuddy")).toBe(false);
      expect(nodes.filter((n) => n.type === "Text").map((n) => String((n.props as { content?: unknown })?.content ?? ""))).toContain("Filming: 2 of 4 shots done");
    });

    it("draws the card with what the bot chose already chosen", async () => {
      const view = VIEW({ proposal: { concept: "A 24-second film of a chai stall in the first monsoon rain", seconds: 24, aspect: "4:5", because: "you said reels" } });
      const p = await build({ client, view });
      expect(p.lint).toEqual([]);
      expect(p.texts).toContain("Chosen from what you said — tap to change");
      expect(p.texts).toContain("A 24-second film of a chai stall in the first monsoon rain");
      // The proposed length sits among the ladder, and every shape is offered.
      expect(p.texts).toContain("24s");
      expect(p.texts).toContain("30s");
      for (const a of ["9:16", "4:5", "1:1", "16:9", "21:9"]) expect(p.texts).toContain(a);
      expect(p.texts).toContain("Create");
      expect(p.paths).toContain("POST /v1/cinema/films");
      // Never a cost, as everywhere else.
      expect(p.texts.join(" ")).not.toMatch(/₹|cost|price/i);
    });

    it("draws a picture's card as a picture: its shapes and no length, and Create makes the picture in this session", async () => {
      const view = VIEW({ proposal: { kind: "picture", concept: "A poster for a cafe's Diwali offer, marigolds and diyas", seconds: 5, aspect: "4:5", because: "" } });
      const p = await build({ client, view });
      expect(p.lint).toEqual([]);
      const card = p.shown("picture");
      const texts = p.textsOf(card);
      expect(texts).toContain("A picture, chosen from what you said — tap to change");
      expect(texts).toContain("A poster for a cafe's Diwali offer, marigolds and diyas");
      for (const a of ["9:16", "4:5", "1:1", "16:9"]) expect(texts).toContain(a);
      // No length ladder at all, and none of a film's words.
      expect(texts.some((t) => /^\d+s$/.test(t))).toBe(false);
      expect(texts).not.toContain("LENGTH");
      expect(texts).not.toContain("You see the shots before anything is filmed.");
      expect(texts).toContain("Create");
      expect(p.pathsOf(card)).toContain("POST /v1/cinema/pictures");
      expect(p.pathsOf(card)).not.toContain("POST /v1/cinema/films");
      const create = card.flatMap((n) => Object.values((n.on ?? {}) as Record<string, unknown>)).flatMap(flat)
        .find((a) => (a as { path?: string }).path === "/v1/cinema/pictures") as { body: Record<string, unknown> };
      expect(create.body).toEqual({ words: "$state.sp_concept", aspect: "$state.sp_ar", session: "s1" });
      expect(p.state).toMatchObject({ sp_kind: "picture", sp_ar: "4:5", sp_concept: "A poster for a cafe's Diwali offer, marigolds and diyas" });
      expect(texts.join(" ")).not.toMatch(/₹|cost|price/i);
    });

    it("draws a 3D idea's card as 3D: a picture of it first, and Create makes that picture", async () => {
      const view = VIEW({ proposal: { kind: "scene", concept: "A matte black Bluetooth speaker on a walnut desk", seconds: 5, aspect: "1:1", because: "" } });
      const p = await build({ client, view });
      expect(p.lint).toEqual([]);
      const card = p.shown("scene");
      const texts = p.textsOf(card);
      expect(texts).toContain("In 3D, chosen from what you said — tap to change");
      expect(texts).toContain("A picture of it first, then built in 3D from the one you like.");
      expect(texts.some((t) => /^\d+s$/.test(t))).toBe(false);
      expect(p.pathsOf(card)).toContain("POST /v1/cinema/pictures");
      expect(p.pathsOf(card)).not.toContain("POST /v1/cinema/films");
      expect(p.pathsOf(card)).not.toContain("POST /v1/cinema/scenes");
    });

    it("keeps a film's card as it was: its length, its shape, and Create makes the film", async () => {
      const view = VIEW({ proposal: { kind: "film", concept: "A 24-second film of a chai stall in the first monsoon rain", seconds: 24, aspect: "4:5", because: "" } });
      const p = await build({ client, view });
      const card = p.shown("film");
      const texts = p.textsOf(card);
      expect(texts).toContain("Chosen from what you said — tap to change");
      expect(texts).toContain("LENGTH");
      expect(texts).toContain("24s");
      expect(texts).toContain("You see the shots before anything is filmed.");
      expect(p.pathsOf(card)).toContain("POST /v1/cinema/films");
      expect(p.state).toMatchObject({ sp_kind: "film", sp_len: "24", sp_ar: "4:5" });
    });

    it("offers the neighbouring kind on every card, as local state with no call", async () => {
      const cases = [
        { kind: "film", seconds: 24, line: "Just a picture instead", to: "picture" },
        { kind: "picture", seconds: 5, line: "Make it a short film instead", to: "film" },
        { kind: "scene", seconds: 5, line: "Just the picture", to: "picture" },
      ] as const;
      for (const c of cases) {
        const view = VIEW({ proposal: { kind: c.kind, concept: "A matte black Bluetooth speaker on a walnut desk", seconds: c.seconds, aspect: "1:1", because: "" } });
        const p = await build({ client, view });
        expect(p.lint).toEqual([]);
        const card = p.shown(c.kind);
        expect(p.textsOf(card)).toContain(c.line);
        const line = card.find((n) => n.type === "Stack" && n.children?.some((k) => (k.props as { content?: string })?.content === c.line));
        const acts = flat((line?.on as Record<string, unknown> | undefined)?.onPress);
        const sets = acts.filter((a) => (a as { kind?: string }).kind === "setState") as { path: string; value: unknown }[];
        expect(sets.find((a) => a.path === "sp_kind")?.value).toBe(c.to);
        expect(acts.some((a) => (a as { kind?: string }).kind === "callEndpoint")).toBe(false);
        // The neighbour is already on the card, hidden until chosen: same concept, no model asked.
        expect(p.textsOf(p.shown(c.to))).toContain("A matte black Bluetooth speaker on a walnut desk");
      }
    });

    it("offers Make it 3D on a picture in the talk only where this server can render, and See it in 3D once built", async () => {
      const made = [{ kind: "picture", id: "p1", at: T0 + 5000, title: "A speaker", url: "/v1/cinema/media/p.png?exp=1&sig=x" }];
      const off = await build({ client, view: VIEW({ made }), scenes: { render: { ok: false, version: null }, scenes: [] } });
      expect(off.lint).toEqual([]);
      expect(off.texts).not.toContain("Make it 3D");
      const on = await build({ client, view: VIEW({ made }), scenes: { render: { ok: true, version: "4.2" }, scenes: [] } });
      expect(on.lint).toEqual([]);
      expect(on.texts).toContain("Make it 3D");
      expect(on.paths).toContain("POST /v1/cinema/scenes");
      const built = await build({ client, view: VIEW({ made }), scenes: { render: { ok: true, version: "4.2" }, scenes: [{ id: "c1", creation: "x", version: 1, ask: "a speaker", status: "done", rounds: 3, error: null, at: T0, from: "p1" }] } });
      expect(built.texts).toContain("See it in 3D");
      expect(built.texts).not.toContain("Make it 3D");
      // No answer from the 3D side is no offer, never a broken page.
      const none = await build({ client, view: VIEW({ made }) });
      expect(none.lint).toEqual([]);
      expect(none.texts).not.toContain("Make it 3D");
    });

    it("draws no card until the bot has something to propose", async () => {
      const p = await build({ client });
      expect(p.texts).not.toContain("Create");
      expect(p.texts).not.toContain("Chosen from what you said — tap to change");
    });

    it("says so when the conversation cannot be read", async () => {
      const deps = fakeDeps({ bots: [...SAMPLE_BOTS], api: {} });
      const built = await buildBotsScreen({
        screenId: "bots.session", client, params: { s: "s1" }, tzOffsetMinutes: IST,
        user: { id: "u1", name: "Aanya" }, can: new Set(DRAWS), desk: { pages: false, notes: false },
      }, deps);
      const texts = walk(built.root as Node).filter((n) => n.type === "Text").map((n) => String((n.props as { content?: unknown })?.content ?? ""));
      expect(texts).toContain("This conversation couldn't be read.");
    });
  });
}
