/** Recipes' doors (routes/bots/cinemaRecipes.ts), their page (screens/bots/cinemaRecipe.ts) and the Reuse button that opens it. */
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
const { registerCinemaRecipeRoutes } = await import("../src/routes/bots/cinemaRecipes.js");
const { RecipeError } = await import("../src/cinema/recipes/index.js");
const { resetConfigForTests } = await import("../src/config.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("./support/fixtures.js");
const { walk, lintTree } = await import("./support/lint.js");
const { CINEMA_EDITS } = await import("./samples/cinemaEdit.js");
const { RECIPES_LIST, RECIPES_SEEN } = await import("./samples/cinemaRecipe.js");
const { bible } = await import("./cinema-rig.js");
import type { RecipeRow, RecipeService } from "../src/cinema/recipes/index.js";

const ROW: RecipeRow = {
  id: "r1", owner_id: "dev-user", kind: "film", name: "Chai ad", origin: "film:SECRET-FILM", words: "a chai ad", blanks: [{ key: "b1", ask: "Place", was: "stall" }],
  settings: { seconds: 12, files: ["kept:u/dev-user/cinema/recipes/r1/file-1-image.png"] }, keep: { bible: bible({ lookRef: "u/dev-user/cinema/recipes/r1/frame.png" }), rhythm: ["SECRET-RHYTHM"] },
  cover: "u/dev-user/cinema/recipes/r1/look.png", makes: [], used: 2, created_ms: 1, updated_ms: 2,
};
async function app(recipes: Partial<RecipeService> | null) {
  const a = Fastify();
  registerCinemaRecipeRoutes(a, { rateLimit: {}, bots: {}, recipes: recipes as RecipeService | null });
  await a.ready();
  return a;
}
const off = () => { process.env.CINEMA_RECIPES = "false"; resetConfigForTests(); };
afterEach(() => { delete process.env.CINEMA_RECIPES; resetConfigForTests(); });

describe("the doors", () => {
  it("are shut when the bot or recipes are off", async () => {
    expect((await (await app(null)).inject({ url: "/v1/cinema/recipes" })).json().code).toBe("cinema_off");
    off();
    expect((await (await app({})).inject({ url: "/v1/cinema/recipes" })).json().code).toBe("recipes_off");
  });

  it("show a recipe with its picture as a link, and never whose it is, where its files are or how it was read", async () => {
    const a = await app({ list: async () => [ROW], get: async () => ROW, shown: async () => [{ at: 1, on: "picture", state: "there", id: "p2", type: "image/png" }] });
    const r = await a.inject({ url: "/v1/cinema/recipes" });
    expect(r.json().recipes[0]).toMatchObject({ id: "r1", kind: "film", name: "Chai ad", needs: null, used: 2, people: ["Ravi", "Meera"], cover: expect.stringMatching(/^\/v1\/cinema\/media\/.*sig=/) });
    const one = await a.inject({ url: "/v1/cinema/recipes/r1" });
    expect(one.json().made).toEqual([{ at: 1, on: "picture", state: "there", id: "p2", type: "image/png", url: expect.stringMatching(/sig=/) }]);
    for (const hidden of ["owner_id", "SECRET", "kept:", "frame.png", "settings"]) expect(r.body + one.body, hidden).not.toContain(hidden);
  });

  it("pass on what was filled in, and refuse in words", async () => {
    const seen: unknown[] = [];
    const a = await app({
      make: async (...x) => { seen.push(x); return { row: ROW, ref: "", say: "On it." }; }, shown: async () => [], save: async (...x) => { seen.push(x); return ROW; },
      rename: async () => { throw new RecipeError("Give it a name."); }, remove: async () => { throw Object.assign(new Error("db down"), { status: 503 }); },
    });
    const r = await a.inject({ method: "POST", url: "/v1/cinema/recipes/r1/make", payload: { values: { b1: "Holi" }, say: "in blue", files: [{ id: "f1" }, "f2", 4] } });
    expect([r.statusCode, r.json().say]).toEqual([202, "On it."]);
    expect(seen[0]).toEqual(["dev-user", "r1", { values: { b1: "Holi" }, say: "in blue", files: ["f1", "f2"] }]);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/recipes", payload: { from: "edit", id: "e1" } })).statusCode).toBe(200);
    expect(seen[1]).toEqual(["dev-user", "edit", "e1"]);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/recipes", payload: { from: "upload", id: "e1" } })).statusCode).toBe(400);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/recipes/r1/rename", payload: {} })).json()).toEqual({ code: "recipe", message: "Give it a name." });
    expect((await a.inject({ method: "DELETE", url: "/v1/cinema/recipes/r1" })).statusCode).toBe(503);
  });
});

const CAN = ["BotsKit", "BotsMotion", "FileUpload", "AudioPlay"];
async function draw(screenId: string, params: Record<string, string>, api: Record<string, unknown>, client: "phone" | "desktop" = "phone", can = CAN) {
  const deps = fakeDeps({ bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }], api });
  const built = await buildBotsScreen({ screenId, client, params, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(can), files: true, desk: { pages: false, notes: false } }, deps);
  return { built, root: built.root as Node, text: JSON.stringify(built.root), state: JSON.stringify((built as { state?: unknown }).state ?? {}) };
}
const recipe = (r: (typeof RECIPES_SEEN)[string], client?: "phone" | "desktop", can?: string[]) => draw("bots.cinema.recipe", { r: r.id }, { [`GET /v1/cinema/recipes/${r.id}`]: r }, client, can);

describe("the page", () => {
  it("draws every kind, all of them, and none, on the phone and in the window", async () => {
    for (const client of ["phone", "desktop"] as const) {
      for (const [k, r] of Object.entries(RECIPES_SEEN)) expect(lintTree((await recipe(r, client)).root), `${client} ${k}`).toEqual([]);
      const all = await draw("bots.cinema.recipe", {}, { "GET /v1/cinema/recipes": RECIPES_LIST }, client);
      expect(lintTree(all.root)).toEqual([]);
      for (const r of RECIPES_LIST.recipes) expect(all.text).toContain(r.name);
      expect((await draw("bots.cinema.recipe", {}, { "GET /v1/cinema/recipes": { recipes: [] } }, client)).text).toContain("Nothing kept yet");
    }
  });

  it("asks for each blank with what it was, and sends what was typed", async () => {
    const { text } = await recipe(RECIPES_SEEN.poster!);
    for (const b of RECIPES_SEEN.poster!.blanks) { expect(text).toContain(b.ask); expect(text).toContain(`"placeholder":"${b.was}"`); }
    expect(text).toContain('"values":{"b1":"$state.rc_b1","b2":"$state.rc_b2","b3":"$state.rc_b3"}');
    expect(text).toContain("/v1/cinema/recipes/r1/make");
    expect(text).toContain("Made with it");
  });

  it("a file is asked for only where it needs one, and where it can't be sent, the talk is", async () => {
    const edits = await recipe(RECIPES_SEEN.edit!);
    expect(edits.text).toContain("Pick a video");
    expect(edits.text).toContain("rc_files.0");
    expect(edits.text).not.toContain("on a schedule");
    expect((await recipe(RECIPES_SEEN.poster!)).text).not.toContain("uploadFile");
    const plain = await recipe(RECIPES_SEEN.edit!, "phone", ["BotsKit"]);
    expect(plain.text).toContain("Send a video to Xobe");
    expect(plain.text).not.toContain("Make it\"");
  });

  it("puts one on a schedule in words, for the cinema bot to make by name", async () => {
    const { text } = await recipe(RECIPES_SEEN.poster!);
    expect(text).toContain('"task":"Make my recipe \\"Festival offer poster\\""');
    expect(text).toContain('"bot":"cinema"');
    expect(text).toContain('"when":"$state.rc_when"');
  });

  it("opened from something made, keeps it; what can't be kept says why in the door's own words", async () => {
    const got = await draw("bots.cinema.recipe", { from: "picture", of: "p1" }, { "POST /v1/cinema/recipes": RECIPES_SEEN.poster });
    expect(got.text).toContain("Festival offer poster");
    const no = await draw("bots.cinema.recipe", { from: "picture", of: "p1" }, {});
    expect(no.text).toContain("couldn't be kept");
    off();
    expect((await draw("bots.cinema.recipe", { from: "picture", of: "p1" }, { "POST /v1/cinema/recipes": RECIPES_SEEN.poster })).text).toContain("aren't available");
  });
});

describe("the button", () => {
  const edit = (client?: "phone" | "desktop") => draw("bots.cinema.edit", { id: "e1" }, { "GET /v1/cinema/edits": CINEMA_EDITS }, client);
  it("is beside Save, and gone while recipes are off", async () => {
    for (const client of ["phone", "desktop"] as const) {
      const { root, text } = await edit(client);
      expect(walk(root).some((n) => n.type === "Text" && n.props?.content === "Reuse")).toBe(true);
      expect(text).toContain('"from":"edit"');
    }
    off();
    expect((await edit()).text).not.toContain("Reuse");
  });
});
