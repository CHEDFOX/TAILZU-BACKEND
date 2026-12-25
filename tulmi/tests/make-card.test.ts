/** Something being made or changed, on its turn in the talk (screens/bots/makeCard.ts), drawn on the phone and in the window. */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.CINEMA = "true"; });
type Node = import("../../shared/types/sdui.js").Node;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");
const { CINEMA_EDITS } = await import("../scripts/bots-render/samples/cinemaEdit.js");
const { createTalkMakes } = await import("../src/cinema/make.js");

const AT = Date.UTC(2026, 9, 28, 13);
const me = (id: string, text: string) => ({ id, role: "me", text, at: AT, opens: [], approvals: [], paise: 0 });
const bot = (id: string, text: string, make: string) => ({ id, role: "bot", text, at: AT + 1, opens: [], approvals: [], paise: 0, by: { slug: "cinema", name: "Kutt", color: "#6b3a5e" }, did: { make } });
const edit = (id: string, o: object = {}) => ({ kind: "edit", edit: { ...CINEMA_EDITS.edits.find((e) => e.id === id)!, ...o } });
const film = (o: object) => ({ kind: "film", film: { id: "f1", title: "Chai in the rain", status: "rendering", hold: null, shots: 3, done: 1, aspect: "9:16", poster: null, film: null, animatic: null, ...o } });
async function draw(turns: unknown[], makes: Record<string, unknown>, client: "phone" | "desktop" = "phone") {
  const s = await buildBotsScreen({ screenId: "bots.talk", client, params: {}, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true } },
    fakeDeps({ api: { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns, makes } } }));
  const all = walk(s.root as Node);
  return { root: s.root as Node, all, texts: all.filter((n) => n.type === "Text").map((n) => String(n.props?.content)), json: JSON.stringify(s) };
}

describe.each(["phone", "desktop"] as const)("on the %s", (client) => {
  it("every kind, being made and there", async () => {
    for (const [ref, v] of [
      ["edit:image:e1:2", edit("e1")], ["edit:video:e2:2", edit("e2")], ["edit:sound:e3:1", edit("e3", { error: "" })], ["edit:video:e4:2", edit("e4")],
      ["film:f1", film({})], ["film:f1", film({ status: "board" })], ["film:f1", film({ status: "done", film: "/v1/cinema/media/f?sig=1", poster: "/v1/cinema/media/p?sig=1" })],
    ] as const) {
      const p = await draw([me("a", "x"), bot("b", "On it.", ref)], { [ref]: v }, client);
      expect(lintTree(p.root), ref).toEqual([]);
      // "On it." has done its work: the thing, or what is happening to it, is there instead.
      if (ref !== "edit:sound:e3:1") expect(p.texts, `${ref} ${JSON.stringify(v).slice(0, 60)}`).not.toContain("On it.");
    }
  });
  it("only the newest of a thing has buttons, and the older turn keeps the version it made", async () => {
    const p = await draw([me("a", "x"), bot("b", "On it.", "edit:image:e1:1"), me("c", "warmer"), bot("d", "On it.", "edit:image:e1:2")], { "edit:image:e1:1": edit("e1"), "edit:image:e1:2": edit("e1") }, client);
    expect(p.texts.filter((t) => t === "Edit")).toHaveLength(1);
    expect(p.all.filter((n) => n.type === "Image" && JSON.stringify(n.props).includes("data:")).length).toBeGreaterThan(1);
  });
  it("the shape is three taps, gone once something is said", async () => {
    const q = bot("b", "Which shape should it be: vertical, wide or square?", "ask:shape:make a video of a chai stall");
    const p = await draw([me("a", "make a video of a chai stall"), q], {}, client);
    expect(lintTree(p.root)).toEqual([]);
    for (const t of ["Vertical", "Wide", "Square"]) expect(p.texts).toContain(t);
    expect(p.json).toContain("/v1/botsapp/talk");
    expect((await draw([me("a", "x"), q, me("c", "Wide"), bot("d", "On it.", "film:f1")], { "film:f1": film({}) }, client)).texts).not.toContain("Square");
  });
});

describe("the service behind it (cinema/make.ts)", () => {
  const made: any[] = [];
  const cinema = { create: async (_u: string, o: any) => { made.push(o); return { film: { id: "f1" } }; }, madeFilm: async (u: string, id: string) => (u === "u1" && id === "f1" ? { id } : null) } as never;
  const row = { id: "e1", kind: "image", head: 2, versions: [{ n: 1, parent: 0 }, { n: 2, parent: 1 }], job: null };
  const edits = {
    song: async (_u: string, o: any) => { made.push(o); return { id: "s1", kind: "sound", versions: [], job: {} }; }, change: async () => row, start: async () => ({ ...row, versions: [], job: { next: {} } }),
    get: async (_u: string, id: string) => (id === "e1" ? row : null), use: async (_u: string, _i: string, n: number) => { made.push({ use: n }); return row; }, list: async () => [row], animate: async () => ({ id: "m1", kind: "video", versions: [], job: {} }),
  } as never;
  const m = createTalkMakes(cinema, edits, { films: () => true, edits: () => true });
  const T = { from: "edit", id: "e1", kind: "image", sent: false, near: true } as const;
  it("asks for the shape before anything is spent, then makes it; a long one goes by its storyboard", async () => {
    expect((await m.make("u1", { do: "film", words: "make a video of rain" }, null, [])).ref).toBe("ask:shape:make a video of rain");
    expect(made).toEqual([]);
    expect((await m.make("u1", { do: "film", words: "make a video of rain", aspect: "9:16" }, null, [])).ref).toBe("film:f1");
    expect(made.pop()).toEqual({ idea: "make a video of rain", length: 10, aspect: "9:16" });
    await m.make("u1", { do: "film", words: "make a video of rain", aspect: "9:16", seconds: 40 }, null, []);
    expect(made.pop()).toMatchObject({ length: 40, lane: "short" });
  });
  it("marks the version a change will be, undoes one step or all of it, and says when there is nothing to undo", async () => {
    expect((await m.make("u1", { do: "change", words: "warmer" }, T, [])).ref).toBe("edit:image:e1:3");
    expect((await m.make("u1", { do: "change", words: "warmer" }, { ...T, from: "picture", id: "p1" }, [])).ref).toBe("edit:image:e1:2");
    expect((await m.make("u1", { do: "undo", to: "last" }, T, [])).ref).toBe("edit:image:e1:1");
    expect(made.pop()).toEqual({ use: 1 });
    await expect(m.make("u1", { do: "undo", to: "last" }, { ...T, from: "picture", id: "p1" }, [])).rejects.toMatchObject({ status: 409 });
    await expect(m.make("u1", { do: "change", words: "warmer" }, null, [])).rejects.toMatchObject({ status: 409 });
  });
  it("reads back only what is the person's", async () => {
    expect(Object.keys(await m.views("u1", ["film:f1", "film:nope", "edit:image:e1:2", "ask:shape:xx"]))).toEqual(["film:f1", "edit:image:e1:2"]);
  });
});
