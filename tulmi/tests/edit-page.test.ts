/** The edit desk's doors (routes/bots/cinemaEdit.ts) and its screen (screens/bots/cinemaEdit.ts), drawn on the phone and in the window. */
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA = "true"; });

type Node = import("../../shared/types/sdui.js").Node;
const { registerCinemaEditRoutes } = await import("../src/routes/bots/cinemaEdit.js");
const { EditError } = await import("../src/cinema/edit/index.js");
const { resetConfigForTests } = await import("../src/config.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");
const { readOp } = await import("../src/cinema/edit/ops.js");
const { CINEMA_EDITS } = await import("../scripts/bots-render/samples/cinemaEdit.js");
import type { EditRow, EditService } from "../src/cinema/edit/index.js";
import type { EditKind } from "../src/cinema/edit/types.js";

const ROW: EditRow = {
  id: "e1", owner_id: "dev-user", kind: "image", name: "A lamp", origin_kind: "picture", origin_id: "p1", origin_key: "u/dev-user/cinema/pictures/p1.png", state: "working", head: 1,
  versions: [{ n: 1, parent: 0, key: "u/dev-user/cinema/edits/e1/v1.png", type: "image/png", seconds: 0, width: 10, height: 10, what: "The original", words: "", at: 1 }],
  job: { words: "bluer", ops: [{ do: "change", text: "SECRET-PROMPT" }], files: [], at: 0, say: "", notes: [], pending: { on: "video", id: "job1", model: "maker/model", usd: 0.5 } },
  reply: "", error: "", paise: 4200, created_ms: 1, updated_ms: 2,
};

async function app(edits: Partial<EditService> | null) {
  const a = Fastify();
  registerCinemaEditRoutes(a, { rateLimit: {}, bots: {}, edits: edits as EditService | null });
  await a.ready();
  return a;
}

describe("the doors", () => {
  it("are shut when the bot or the desk is off", async () => {
    expect((await (await app(null)).inject({ url: "/v1/cinema/edits" })).json().code).toBe("cinema_off");
    process.env.CINEMA_EDIT = "false"; resetConfigForTests();
    expect((await (await app({})).inject({ url: "/v1/cinema/edits" })).json().code).toBe("edit_off");
    delete process.env.CINEMA_EDIT; resetConfigForTests();
  });
  it("show a project with links, and never whose it is, where its files are, who made it or what it cost", async () => {
    const r = await (await app({ studio: false, list: async () => [ROW] })).inject({ url: "/v1/cinema/edits" });
    const e = r.json().edits[0];
    expect(e).toMatchObject({ id: "e1", state: "working", doing: "Making the change", asked: "bluer" });
    expect(e.versions[0].url).toMatch(/^\/v1\/cinema\/media\/.*sig=/);
    for (const hidden of ["owner_id", "origin_key", "paise", "4200", "maker/model", "SECRET-PROMPT", "job1"]) expect(r.body).not.toContain(hidden);
  });
  it("pass on what was asked, files by id or as attached, and refuse in words", async () => {
    const seen: unknown[] = [];
    const a = await app({ change: async (...x) => { seen.push(x); return ROW; }, open: async () => { throw new EditError("That isn't something of yours I can open.", 404); }, song: async (...x) => { seen.push(x); return ROW; } });
    expect((await a.inject({ method: "POST", url: "/v1/cinema/edits/e1/change", payload: { words: "bluer", files: ["f1", { id: "f2", name: "x" }, 3] } })).statusCode).toBe(202);
    expect(seen[0]).toEqual(["dev-user", "e1", { words: "bluer", files: ["f1", "f2"] }]);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/edits", payload: { from: "picture", id: "p9" } })).statusCode).toBe(404);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/edits", payload: { from: "song", id: "p9" } })).statusCode).toBe(400);
    expect((await a.inject({ method: "POST", url: "/v1/cinema/edits/songs", payload: { words: "x", seconds: "60" } })).statusCode).toBe(202);
    expect(seen[1]).toEqual(["dev-user", { words: "x", lyrics: "", instrumental: false, seconds: 60 }]);
  });
});

const CAN = ["BotsKit", "BotsMotion", "FileUpload", "AudioPlay"];
async function draw(params: Record<string, string>, client: "phone" | "desktop" = "phone", api: Record<string, unknown> = { "GET /v1/cinema/edits": CINEMA_EDITS }) {
  const deps = fakeDeps({ bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Films", builtin: true }], api });
  const built = await buildBotsScreen({ screenId: "bots.cinema.edit", client, params, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" }, can: new Set(CAN), desk: { pages: false, notes: false } }, deps);
  return { built, root: built.root as Node, text: JSON.stringify(built.root) };
}
/** Every body an action on the screen would send, wherever it is nested. */
function bodies(x: unknown, out: { path: string; body?: { ops?: unknown[] } }[] = []): typeof out {
  if (!x || typeof x !== "object") return out;
  const o = x as { kind?: unknown; path?: unknown };
  if (o.kind === "callEndpoint") out.push(o as never);
  for (const v of Object.values(x)) bodies(v, out);
  return out;
}

describe("the screen", () => {
  it("draws every kind and state on the phone and in the window", async () => {
    for (const client of ["phone", "desktop"] as const) {
      for (const params of [...CINEMA_EDITS.edits.map((e) => ({ id: e.id })), {}] as Record<string, string>[]) {
        const { root } = await draw(params, client);
        expect(lintTree(root), `${client} ${JSON.stringify(params)}`).toEqual([]);
        expect(walk(root).length).toBeGreaterThan(5);
      }
    }
  });
  it("every tool on it is an edit the desk takes", async () => {
    const kinds: Record<string, EditKind> = { e1: "image", e2: "video", e3: "sound" };
    for (const [id, kind] of Object.entries(kinds)) {
      const { root } = await draw({ id });
      const sent = bodies(root).flatMap((c) => c.body?.ops ?? []);
      // A handful worth a tap; everything else is said.
      expect(sent.length, id).toBe(3);
      for (const raw of sent) {
        expect(readOp(raw, { kind, seconds: 24, files: 0, studio: false }), JSON.stringify(raw)).toHaveProperty("op");
      }
    }
  });
  it("is the thing and one box; Undo and Redo only when there is somewhere to go; nothing to press while it works", async () => {
    const pic = (await draw({ id: "e1" })).text;
    for (const t of ["Undo", "Redo", "Save", "Delete", "what to change"]) expect(pic).toContain(t);
    const song = (await draw({ id: "e3" })).text;
    expect(song).toContain("Undo");
    expect(song).not.toContain('"Redo"');
    const w = (await draw({ id: "e4" })).text;
    expect(w).toContain("Making the change (2 of 3)");
    for (const t of ["Undo", "Save", "what to change", "Vertical"]) expect(w).not.toContain(t);
  });
  it("with nothing open, points at Xobe", async () => {
    const { text } = await draw({});
    expect(text).toContain("Open Xobe");
    expect(text).toContain('"tabId":"talk"');
  });
  it("opens a picture of theirs, or says it can't", async () => {
    const one = CINEMA_EDITS.edits[0]!;
    expect((await draw({ from: "picture", of: "p1" }, "phone", { "GET /v1/cinema/edits": { studio: false, edits: [] }, "POST /v1/cinema/edits": one })).text).toContain(one.name);
    expect((await draw({ from: "picture", of: "p1" }, "phone", { "GET /v1/cinema/edits": { studio: false, edits: [] } })).text).toContain("couldn't be opened");
  });
});
