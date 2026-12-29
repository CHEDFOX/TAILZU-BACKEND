/**
 * EVERY WINDOW PAGE CAN BE SCROLLED TO ITS END (experience/bots/kit.ts deskPage). The window itself never scrolls: a page's column does,
 * or a box inside it. A page told to stay put (`fixed`: its column hides what sticks out of it) with no such box in it looks right while
 * it is short, and then whatever is longer than the window is out of reach, the wheel doing nothing. Xobe's chat was, and the page of a
 * call with its document. Read from the trees of every screen as the render samples fill them, so a new page is looked at too.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DEV_SKIP_AUTH = "true";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.NODE_ENV = "test";
});

type Node = import("../../shared/types/sdui.js").Node;
const { BOTS_SCREENS, RETIRED_SCREENS, buildBotsScreen } = await import("../src/experience/bots/index.js");
const { IST, fakeDeps } = await import("./support/fixtures.js");
const { walk } = await import("./support/lint.js");
const { SAMPLES, apiFor } = await import("./samples/index.js");

const ALL = { has: () => true } as unknown as Set<string>;
const RETIRED = new Set(Object.keys(RETIRED_SCREENS));
const overflow = (n: Node): unknown => (n.style as { overflowY?: unknown } | undefined)?.overflowY;
/** A page of its own inside the window's (the editor): it takes the room there is, shrinks with it, and fits or scrolls what is in it by itself. */
const ownPage = (n: Node): boolean => {
  const s = n.style as { flexGrow?: unknown; flexShrink?: unknown; minHeight?: unknown } | undefined;
  return n.type === "LiveView" && s?.flexGrow === 1 && s.flexShrink === 1 && s.minHeight === 0;
};
const scrolls = (n: Node): boolean => overflow(n) === "auto" || overflow(n) === "scroll" || n.type === "Scroll" || ownPage(n);

describe("the window's pages", () => {
  it("no page hides what is longer than the window with nothing in it that scrolls", async () => {
    const stuck = new Set<string>(), fixed = new Set<string>();
    let pages = 0;
    const builds = [
      ...[...BOTS_SCREENS.keys()].map((id) => ({ id, params: {}, variant: "with nothing in it", deps: async () => fakeDeps() })),
      ...SAMPLES.map((x) => ({ id: x.id, params: x.deskParams ?? x.params ?? {}, variant: x.variant ?? "", deps: async () => fakeDeps({ ...(x.fake ?? {}), api: await apiFor(x) }) })),
    ].filter((x) => !RETIRED.has(x.id));
    for (const b of builds) {
      const s = await buildBotsScreen({
        screenId: b.id, client: "desktop", params: b.params as Record<string, string>, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" },
        can: ALL, blocks: ALL, desk: { pages: true, notes: true },
      }, await b.deps()).catch(() => null);
      if (!s?.root) continue;
      pages++;
      for (const n of walk(s.root as Node).filter((x) => overflow(x) === "hidden")) {
        fixed.add(b.id);
        if (!walk(n).some(scrolls)) stuck.add(`${b.id} ${b.variant}`.trim());
      }
    }
    expect(pages).toBeGreaterThan(150);
    expect([...stuck]).toEqual([]);
    // The pages that do stay put, each scrolling in a box of its own: with none here, the line above would say nothing.
    expect([...fixed].sort()).toEqual(["bots.cinema.edit", "bots.code.job", "bots.spaces"]);
  }, 60_000);
});
