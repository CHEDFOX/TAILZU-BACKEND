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
  it("draws every kind, state and start on the phone and in the window", async () => {
    for (const client of ["phone", "desktop"] as const) {
      for (const params of [...CINEMA_EDITS.edits.map((e) => ({ id: e.id })), { new: "song" }, { new: "file" }, {}] as Record<string, string>[]) {
        const { root } = await draw(params, client);
        expect(lintTree(root), `${client} ${JSON.stringify(params)}`).toEqual([]);
        expect(walk(root).length).toBeGreaterThan(5);
      }
    }
  });
  it("every tool on it is an edit the desk takes", async () => {
    const kinds: Record<string, EditKind> = { e1: "image", e2: "video", e3: "sound" };
    const typed: Record<string, unknown> = { ce_w: "words", ce_from: "0:03", ce_to: "0:12", ce_at: "bottom", ce_area: "left", ce_lyrics: "la la" };
    for (const [id, kind] of Object.entries(kinds)) {
      const { root } = await draw({ id });
      const sent = bodies(root).flatMap((c) => c.body?.ops ?? []);
      expect(sent.length, id).toBeGreaterThan(20);
      for (const raw of sent) {
        const op = Object.fromEntries(Object.entries(raw as object).map(([k, v]) => [k, typeof v === "string" && v.startsWith("$state.") ? typed[v.slice(7)] : v]));
        expect(readOp(op, { kind, seconds: 24, files: 1, studio: true }), JSON.stringify(raw)).toHaveProperty("op");
      }
    }
  });
  it("offers a song's insides only where there is a music studio, and nothing to change while it works", async () => {
    expect((await draw({ id: "e3" })).text).toContain("Make this part again");
    expect((await draw({ id: "e3" }, "phone", { "GET /v1/cinema/edits": { ...CINEMA_EDITS, studio: false } })).text).not.toContain("Make this part again");
    const w = (await draw({ id: "e4" })).text;
    expect(w).toContain("Making the change (2 of 3)");
    expect(w).not.toContain("Say what to change");
  });
  it("opens a picture of theirs, or says it can't", async () => {
    const one = CINEMA_EDITS.edits[0]!;
    expect((await draw({ from: "picture", of: "p1" }, "phone", { "GET /v1/cinema/edits": { studio: false, edits: [] }, "POST /v1/cinema/edits": one })).text).toContain(one.name);
    expect((await draw({ from: "picture", of: "p1" }, "phone", { "GET /v1/cinema/edits": { studio: false, edits: [] } })).text).toContain("couldn't be opened");
  });
});
