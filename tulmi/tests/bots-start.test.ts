/**
 * START SOMETHING (screens/bots/botsStart.ts): the bots as a launcher, one living tile a row, each with its name and a short
 * line on what it can do; every built-in in a group or deliberately not a tile.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { builtinBots } = await import("../src/bots/builtin.js");
const { CINEMA_3D_LINE, GROUPED_SLUGS, NOT_TILED, START_LINES, START_TILE_HEIGHT, START_STAGE, START_TOP_STAGE, START_FIT_HEIGHT, START_PAD, START_SUB_LINES, BLANK_NAME } = await import("../src/experience/bots/screens/bots/botsStart.js");

const build = (client: "phone" | "desktop", can: (c: string) => boolean = () => true) => buildBotsScreen({
  screenId: SCREENS.start, client, params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
  can: { has: can } as unknown as Set<string>, desk: { pages: client === "desktop", notes: true },
}, fakeDeps({}));

describe("Start something", () => {
  it("every built-in is in a group, or deliberately not a tile", () => {
    for (const b of builtinBots()) expect(GROUPED_SLUGS.includes(b.slug) || NOT_TILED.includes(b.slug), b.slug).toBe(true);
  });

  it("draws each group as living tiles, ONE A ROW, taller than Home's, each saying what its bot can do", async () => {
    const s = await build("phone", (c) => c !== "BotTilesStage");
    const tiles = walk(s.root!).filter((n) => n.type === "BotTiles");
    expect(tiles.length).toBeGreaterThan(0);
    for (const t of tiles) {
      expect(t.props!.columns).toBe(1);
      expect(t.props!.height).toBe(START_TILE_HEIGHT);
      expect(t.props!.stage).toBeUndefined();
      expect(START_TILE_HEIGHT).toBeGreaterThan(104);
    }
    const specs = tiles.flatMap((t) => t.props!.tiles as Array<{ slug: string; sub: string; state: string }>);
    const plan = specs.find((x) => x.slug === "plan")!;
    expect(plan.sub).toBe(START_LINES.plan);
    // A description, never a status: no bot here reads "Working · …".
    for (const x of specs) expect(x.state).toBe("idle");
    // Make a bot opens the list: the first tile on the page, on its own.
    expect(specs[0]!.slug).toBe("make");
    expect(specs.filter((x) => x.slug === "make").length).toBe(1);
  });

  it("a build that can: the name on top of each card, the bot under it, the card ending just below its line; all from the server", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const root = (await build(client)).root!;
      const tiles = walk(root).filter((n) => n.type === "BotTiles");
      expect(tiles.length).toBeGreaterThan(0);
      for (const t of tiles) {
        // One card a BotTiles, so the name laid over it never depends on how the card above wrapped.
        const specs = t.props!.tiles as Array<{ name: string; label: string; sub: string }>;
        expect(specs.length).toBe(1);
        // The tile's own name is a blank line; the real one is in its label for a screen reader.
        expect(specs[0]!.name).toBe(BLANK_NAME);
        expect(specs[0]!.label.length).toBeGreaterThan(specs[0]!.sub.length);
        expect(t.props!.stage).toBe(START_TOP_STAGE);
        expect(START_TOP_STAGE).toBeGreaterThan(START_STAGE);
        expect(t.props!.subLines).toBe(START_SUB_LINES);
        // The least a card with one line takes: a longer line grows its own card, and none is padded out for three.
        expect(t.props!.height).toBe(START_FIT_HEIGHT);
        expect(t.props!.nameTop).toBeUndefined();
      }
      // Each card's name, over its top, that a tap goes through.
      const cards = walk(root).filter((n) => n.type !== "BotTiles" && (n.children ?? []).some((k) => (k as { type: string }).type === "BotTiles"));
      expect(cards.length).toBe(tiles.length);
      const names = cards.map((c) => (c.children as Array<{ type: string; props?: { content?: string }; style?: Record<string, unknown> }>).find((k) => k.type === "Text")!);
      for (const n of names) {
        expect(n.style).toMatchObject({ position: "absolute", top: START_PAD + 1, left: START_PAD + 1, pointerEvents: "none", textTransform: "uppercase" });
      }
      // Make a bot first, then the bots.
      expect(names[0]!.props!.content).toBe("Make a bot");
      expect(names.map((n) => n.props!.content)).toContain("Nudj");
    }
  });

  it("has no subtext under the title, no Done at the foot, and keeps Back at the top", async () => {
    const s = await build("phone");
    const all = JSON.stringify(s);
    expect(all).not.toContain("Or just say it in Xobe");
    expect(walk(s.root!).some((n) => n.type === "Text" && (n.props as { content?: string })?.content === "Done")).toBe(false);
    // The back arrow is outside the Screen that scrolls.
    const kids = (s.root!.children ?? []) as Array<{ type: string }>;
    const screenAt = kids.findIndex((k) => k.type === "Screen");
    expect(JSON.stringify(kids.slice(0, screenAt))).toContain('"accessibilityLabel":"Back"');
    expect(JSON.stringify(kids[screenAt])).not.toContain('"accessibilityLabel":"Back"');
    // Nobody's own bots yet: no empty "Yours" heading.
    expect(all).not.toContain("Nothing yet");
  });

  it("every line says what the bot is, then what it does, and fits three lines of a tile", () => {
    for (const [slug, line] of [...Object.entries(START_LINES), ["cinema (films off)", CINEMA_3D_LINE] as const]) {
      expect(line.length, slug).toBeLessThanOrEqual(116);
      expect(line, slug).toMatch(/^An? [^.]+\. \S/);
    }
  });

  it("a build that cannot draw the living tiles gets the same rows, still, one a row", async () => {
    const s = await build("phone", (c) => c !== "BotsMotion");
    expect(walk(s.root!).some((n) => n.type === "BotTiles")).toBe(false);
    expect(JSON.stringify(s)).toContain(START_LINES.plan);
  });

  it("keeps to the kit on both clients, alive or still", async () => {
    for (const client of ["phone", "desktop"] as const) {
      for (const can of [() => true, (c: string) => c !== "BotsMotion"]) {
        const s = await build(client, can);
        expect(lintTree(s.root!, { client }), client).toEqual([]);
      }
    }
  });
});
