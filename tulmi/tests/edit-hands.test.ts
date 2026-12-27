/** The edit screen to touch (cinema/edit/hands, screens/bots/editByHand.ts): the page itself, what it is told, and what each thing it says does. */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.CINEMA = "true"; process.env.PUBLIC_ORIGIN = "https://api.test"; });

type Node = import("../../shared/types/sdui.js").Node;
const { handsPage, LIVE_MAX } = await import("../src/cinema/edit/hands/page.js");
const { told } = await import("../src/experience/bots/screens/bots/editByHand.js");
const { LOOKS, TRACKS, OPS, readOp, isOp } = await import("../src/cinema/edit/ops.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");
const { CINEMA_EDITS, EDITS_BY_HAND } = await import("../scripts/bots-render/samples/cinemaEdit.js");
import type { EditKind } from "../src/cinema/edit/types.js";
import type { BotsCtx } from "../src/experience/bots/kit.js";
import type { EditView } from "../src/experience/bots/screens/bots/editView.js";

const HTML = handsPage("https://api.test");
const SCRIPT = HTML.slice(HTML.indexOf("<script>") + 8, HTML.lastIndexOf("</script>"));

describe("the page", () => {
  it("runs its own script and no other, reads files from us alone, and holds nothing of anybody's", () => {
    expect(() => new Function(SCRIPT)).not.toThrow();
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(HTML)![1]!;
    expect(csp).toContain(`script-src 'sha256-${createHash("sha256").update(SCRIPT, "utf8").digest("base64")}'`);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("media-src https://api.test;");
    expect(csp).not.toContain("connect-src");
    // The same for everyone and every time: the app keeps the page while its HTML is the same.
    expect(handsPage("https://api.test")).toBe(HTML);
    expect(HTML.length).toBeLessThan(200_000);
    for (const no of ["fetch(", "XMLHttpRequest", "localStorage", "innerHTML", "eval("]) expect(SCRIPT, no).not.toContain(no);
  });
  it("an address that isn't one is not written into its policy", () => {
    expect(handsPage(`https://x.test"><script>`)).not.toContain("x.test");
  });
  it("offers only edits the desk takes", () => {
    const names = [...SCRIPT.matchAll(/\bdo: "([a-z]+)"/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(20);
    for (const n of names) expect(isOp(n), n).toBe(true);
    // Every one written out whole is read as it stands, for a kind it is on.
    const whole = [...SCRIPT.matchAll(/\{ do: "([a-z]+)"((?:, (?:pick: "[a-z0-9:-]+"|amount: [\d.]+|blur: [\d.]+))*) \}/g)];
    for (const [, name, rest] of whole) {
      if (name === "adjust" && !rest) continue; // filled in by the sliders
      const kind = OPS[name as keyof typeof OPS].on[0] as EditKind;
      const op = { do: name, from: 1, to: 4, area: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, ...Object.fromEntries([...rest!.matchAll(/(\w+): ("?)([^",]+)\2/g)].map((m) => [m[1], m[2] ? m[3] : Number(m[3])])) };
      expect(readOp(op, { kind, seconds: 10, files: 0, studio: true }), JSON.stringify(op)).toHaveProperty("op");
    }
    const looks = /var LOOKS = \{([\s\S]*?)\n\};/.exec(SCRIPT)![1]!;
    for (const l of LOOKS) expect(looks, l).toMatch(new RegExp(`(^|[\\s"])${l}"?: \\[`));
    for (const m of /var INSTRUMENTS = (\[.*\]);/.exec(SCRIPT)![1]!.matchAll(/", "([a-z_]+)"\]/g)) expect(TRACKS).toContain(m[1]);
  });
});

const CTX = (o: Partial<BotsCtx> = {}): BotsCtx => ({ client: "phone", can: new Set(["LiveView"]), ...o }) as BotsCtx;
describe("what it is told", () => {
  it("the version on show, where Undo and Redo go, its edits, its parts, and full addresses", () => {
    const t = told(CTX(), true, EDITS_BY_HAND.e1!, 7)!;
    expect(t).toMatchObject({ at: 7, id: "e1", kind: "image", v: 2, undo: 1, redo: 3, busy: false, takes: [], studio: true });
    const e = { ...EDITS_BY_HAND.e3!, head: 3, versions: [...EDITS_BY_HAND.e3!.versions, { ...EDITS_BY_HAND.e3!.versions[0]!, n: 3, parent: 1, take: 4 }, { ...EDITS_BY_HAND.e3!.versions[0]!, n: 4, parent: 1, take: 4, url: "/v1/x" }] } as EditView;
    expect(told(CTX(), true, e)).toMatchObject({ takes: [3, 4] });
    expect(told(CTX(), true, { ...e, head: 4 })!.url).toBe("https://api.test/v1/x");
  });
  it("whether a video plays in the page: an iPhone only when its build says so", () => {
    const v = EDITS_BY_HAND.e2!;
    expect(told(CTX({ platform: "ios" }), true, v)!.inline).toBe(false);
    expect(told(CTX({ platform: "ios", can: new Set(["LiveView", "LiveViewInline"]) }), true, v)!.inline).toBe(true);
    expect(told(CTX({ platform: "android" }), true, v)!.inline).toBe(true);
    expect(told(CTX({ client: "desktop" }), true, v)).toMatchObject({ inline: true, wide: true });
  });
  it("is never more than the apps hand over, however much is written in a picture", () => {
    const found = Array.from({ length: 60 }, (_, i) => ({ text: `${i} ${"word ".repeat(39)}`, area: { x: 0.123, y: 0.456, w: 0.1, h: 0.1 } }));
    const layers = Array.from({ length: 80 }, (_, i) => ({ n: i + 2, on: true, what: "Changed: ".repeat(20) }));
    const t = told(CTX(), true, { ...EDITS_BY_HAND.e1!, name: "x".repeat(400), reply: "y".repeat(900), found, layers })!;
    expect(JSON.stringify(t).length).toBeLessThan(LIVE_MAX);
    expect(t.found!.length).toBeGreaterThan(0);
  });
});

async function draw(id: string, client: "phone" | "desktop", can = ["BotsKit", "BotsMotion", "FileUpload", "AudioPlay", "LiveView"]) {
  const deps = fakeDeps({ bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }], api: { "GET /v1/cinema/edits": CINEMA_EDITS, [`GET /v1/cinema/edits/${id}`]: EDITS_BY_HAND[id] } });
  const built = await buildBotsScreen({ screenId: "bots.cinema.edit", client, params: { id }, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(can), desk: { pages: false, notes: false } }, deps);
  return { built, root: built.root as Node };
}
describe("the screen it is on", () => {
  it("is its name, the page and the one box, on the phone and in the window", async () => {
    for (const client of ["phone", "desktop"] as const) for (const id of ["e1", "e2", "e3"]) {
      const { root } = await draw(id, client);
      expect(lintTree(root), `${client} ${id}`).toEqual([]);
      const all = walk(root) as unknown as { node?: Node }[];
      const text = JSON.stringify(root);
      expect(all.length).toBeGreaterThan(5);
      expect(text.match(/"type":"LiveView"/g)).toHaveLength(1);
      // Nothing round it scrolls, or a finger drawing on it would move the page instead.
      expect(text).not.toContain('"type":"Screen"');
      expect(text).toContain("what to change");
      expect(text).toContain('"pick":"$state.ce_pick"');
      expect(text.includes('"takes":2')).toBe(id === "e3");
    }
  });
  it("everything the page says is done, as a call of the person's own", async () => {
    const live = JSON.stringify((await draw("e1", "phone")).root);
    const says = new Set([...SCRIPT.matchAll(/up\(\{ t: "([a-z]+)"/g)].map((m) => m[1]!).concat(["do", "put"]));
    says.delete("ready"); // the app's own
    expect([...says].sort()).toEqual(["do", "drop", "layers", "pick", "put", "say", "use", "words"]);
    for (const t of says) expect(live, t).toContain(`"eq":["live.t","${t}"]`);
  });
  it("a build that can't run a page keeps the plain screen", async () => {
    expect(JSON.stringify((await draw("e1", "phone", ["BotsKit", "FileUpload"])).root)).not.toContain("LiveView");
  });
});
