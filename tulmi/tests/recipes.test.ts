/** Recipes (src/cinema/recipes): what is kept of something made, the blanks filled in, and the same thing made again. */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; });

const { fill, plainName, readBlanks, readRecipe, reword } = await import("../src/cinema/recipes/ask.js");
const { fromEdit, fromFilm, fromPicture, stepsOf } = await import("../src/cinema/recipes/from.js");
const { needs, RECIPES_MOST, RecipeService } = await import("../src/cinema/recipes/service.js");
const { recipePort } = await import("../src/cinema/recipes/index.js");
const { uploads } = await import("../src/cinema/uploads.js");
const { recipeKey, pictureKey } = await import("../src/cinema/media.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { bible, card } = await import("./cinema-rig.js");
import type { RecipeDeps } from "../src/cinema/recipes/service.js";
import type { RecipeRow } from "../src/cinema/recipes/types.js";
import type { EditRow, EditVersion } from "../src/cinema/edit/types.js";

const POSTER = "a Diwali poster for my sweet shop Mithaas, 30% off, till Sunday, warm golden light";
const v = (n: number, o: Partial<EditVersion> = {}): EditVersion => ({ n, parent: n - 1, key: `k/v${n}.png`, type: "image/png", seconds: 0, width: 100, height: 100, what: "", words: "", at: n, bytes: 1, ...o }) as EditVersion;
const row = (o: Partial<EditRow> = {}): EditRow => ({
  id: "e1", owner_id: "u1", kind: "image", name: "It", origin_kind: "upload", origin_id: "up1", origin_key: "k/o", state: "ready", head: 1, versions: [v(1, { parent: 0 })], job: null, reply: "", error: "",
  paise: 0, created_ms: 1, updated_ms: 1, ...o,
}) as EditRow;

describe("what changes in a request", () => {
  it("is only ever words that are really there, four at most, and none inside another", () => {
    const got = readBlanks({ name: ' "Festival  offer poster" ', blanks: [
      { was: "Diwali", ask: "Occasion" }, { was: "Holi", ask: "Not in it" }, { was: "30% off", ask: "Offer" }, { was: "30%", ask: "Inside the offer" }, { was: "till Sunday", ask: "" }, { was: 4, ask: "x" },
    ] }, POSTER);
    expect(got).toEqual({ name: "Festival offer poster", blanks: [{ key: "b1", ask: "Occasion", was: "Diwali" }, { key: "b2", ask: "Offer", was: "30% off" }] });
    expect(readBlanks({}, POSTER)).toEqual({ name: "a Diwali poster for my", blanks: [] });
    expect(plainName("   ")).toBe("My recipe");
  });

  it("is filled in wherever it stood, in the lyrics too, and one is never taken for another", () => {
    const blanks = [{ key: "b1", ask: "Who", was: "Riya" }, { key: "b2", ask: "From", was: "Kabir" }];
    expect(fill({ words: "a song for Riya from Kabir", lyrics: "Riya, Riya\nlove, Kabir" }, blanks, { b1: "Kabir", b2: "Riya" })).toEqual({ words: "a song for Kabir from Riya", lyrics: "Kabir, Kabir\nlove, Riya" });
    expect(fill({ words: "a song for Riya" }, blanks, { b1: "  ", b9: "x" })).toEqual({ words: "a song for Riya" });
  });

  it("a difference is written in by a model, and said after the request when none can be asked", async () => {
    const think = async () => ({ json: { words: POSTER.replace("Diwali", "Holi") }, text: "", usd: 0.01 });
    expect(await reword(think, { words: POSTER }, "for Holi")).toEqual({ words: POSTER.replace("Diwali", "Holi"), usd: 0.01 });
    const down = async () => { throw new Error("down"); };
    expect((await reword(down, { words: POSTER, lyrics: "la" }, "for Holi"))).toEqual({ words: `for Holi\nEverything else as here: ${POSTER}`, lyrics: "la", usd: 0 });
    expect(await readRecipe(down, POSTER, "a picture")).toEqual({ name: "a Diwali poster for my", blanks: [], usd: 0 });
    // Lyrics left out of the answer are as they were.
    expect(await reword(think, { words: POSTER, lyrics: "la la" }, "for Holi")).toMatchObject({ lyrics: "la la" });
  });
});

describe("what is kept", () => {
  const picture = { id: "p1", ownerId: "u1", words: POSTER, kind: "poster", key: "k/p1", type: "image/png" } as never;

  it("of a picture: its words and its look; one made of a photo needs a photo", () => {
    expect(fromPicture(picture)).toEqual({ kind: "picture", words: POSTER, settings: {}, look: "k/p1" });
    expect(fromPicture({ ...(picture as object), kind: "edit" } as never).settings).toEqual({ photo: true });
  });

  it("of a picture changed since: the changes are part of what is asked, and the last look is the one", () => {
    const e = row({ origin_kind: "picture", origin_id: "p1", head: 3, versions: [v(1, { parent: 0 }), v(2, { words: "make it warmer.", what: "Warmer", ops: [{ do: "change", text: "warmer" }], stack: { base: 1, on: [2] } }), v(3, { what: "Square", ops: [{ do: "crop", pick: "1:1" }], stack: { base: 1, on: [-2, 3] } })] });
    // The second was switched off again: only what is on counts.
    expect(fromEdit(e, { picture })).toEqual({ kind: "picture", words: `${POSTER}\nAlso: Square.`, settings: {}, look: "k/v3.png" });
  });

  it("of a file of theirs: the edits, with their files counted across them, and nothing that was only about that one", () => {
    const e = row({ head: 4, versions: [v(1, { parent: 0 }),
      v(2, { what: "Logo", ops: [{ do: "place", file: 1 }], files: ["logo"], stack: { base: 1, on: [2] } }),
      v(3, { what: "Erased", ops: [{ do: "erase", area: { x: 0, y: 0, w: 0.2, h: 0.2 } }], stack: { base: 1, on: [2, 3] } }),
      v(4, { what: "Badge", ops: [{ do: "place", file: 1 }, { do: "adjust", brightness: 0.2, area: { x: 0, y: 0, w: 1, h: 0.5 } }], files: ["badge"], stack: { base: 1, on: [2, 3, 4] } })] } as never);
    expect(stepsOf(e)).toEqual({ ops: [{ do: "place", file: 1 }, { do: "place", file: 2 }, { do: "adjust", brightness: 0.2 }], files: ["logo", "badge"], did: "Logo, Badge" });
    expect(fromEdit(e, {})).toMatchObject({ kind: "edit", settings: { thing: "image", files: ["logo", "badge"] }, look: "k/v4.png" });
    expect(fromEdit(row(), {})).toEqual({ why: expect.stringMatching(/Nothing has been changed/) });
    expect(fromEdit(row({ versions: [], head: 0 }), {})).toEqual({ why: expect.stringMatching(/isn't made yet/) });
  });

  it("of a song and of a picture brought to life: what was asked beside the words", () => {
    expect(fromEdit(row({ kind: "sound", origin_kind: "song", versions: [v(1, { parent: 0, words: "a soft birthday song for Riya", seconds: 58, asked: { seconds: 60, lyrics: "Happy birthday", instrumental: false } })] }), {}))
      .toEqual({ kind: "song", words: "a soft birthday song for Riya", settings: { seconds: 60, lyrics: "Happy birthday" } });
    expect(fromEdit(row({ kind: "video", origin_kind: "motion", versions: [v(1, { parent: 0, words: "slow zoom", seconds: 5.04 })] }), {})).toEqual({ kind: "move", words: "slow zoom", settings: { seconds: 5 } });
  });

  it("of a film: its whole look and its rhythm, once there is a script", () => {
    const f = { idea: "a chai ad", length: 12, aspect: "9:16", tier: "standard", voice: "Kore", lane: "film", script: null, shots: [] };
    expect(fromFilm(f as never)).toEqual({ why: expect.stringMatching(/isn't made yet/) });
    const k = fromFilm({ ...f, script: { bible: bible({ lookRef: "k/look" }), shots: [card(1), card(2)] }, shots: [{ still: null }, { still: "k/still2" }] } as never);
    expect(k).toMatchObject({ kind: "film", words: "a chai ad", look: "k/still2", settings: { seconds: 12, aspect: "9:16", voice: "Kore", lane: "film", language: "hi" } });
    expect((k as { keep: { rhythm: string[] } }).keep.rhythm).toHaveLength(2);
  });
});

/** The service over a pretend cinema bot and edit desk, with a real table and files. */
function shop(o: { ai?: boolean; films?: boolean; edits?: boolean; think?: (a: { purpose: string; user: unknown }) => Promise<unknown>; patience?: number } = {}) {
  const files = new Map<string, Buffer>([["k/p1", Buffer.from("poster")], ["k/still", Buffer.from("still")], ["k/ravi", Buffer.from("ravi")], ["k/v2.png", Buffer.from("v2")]]);
  const asked: { what: string; o: any }[] = [], told: string[] = [], charged: number[] = [];
  const clock = { t: 1_800_000_000_000 };
  const edits: Record<string, EditRow> = {
    e1: row({ head: 2, versions: [v(1, { parent: 0 }), v(2, { what: "Logo", ops: [{ do: "place", file: 1 }], files: ["logo"], stack: { base: 1, on: [2] } } as never)] }),
    s1: row({ id: "s1", kind: "sound", origin_kind: "song", versions: [v(1, { parent: 0, words: "a birthday song for Riya", asked: { seconds: 60 }, seconds: 60 })] }),
    p1open: row({ id: "p1open", origin_kind: "picture", origin_id: "p1" }),
  };
  const pics = new Map<string, any>([["p1", { id: "p1", ownerId: "u1", words: POSTER, kind: "poster", key: "k/p1", type: "image/png" }], ["face", { id: "face", ownerId: "u1", words: "make me a cartoon", kind: "edit", key: "k/p1", type: "image/png" }]]);
  const film: any = { id: "f1", ownerId: "u1", idea: "a chai ad", length: 12, aspect: "9:16", tier: "standard", voice: "Kore", lane: "short", script: { bible: bible({ characters: [{ ...bible().characters[0]!, ref: "k/ravi" }] }), shots: [card(1)] }, shots: [{ still: "k/still" }] };
  let n = 0, fail: Error | null = null;
  let gate: Promise<void> = Promise.resolve();
  const made = (id: string, kind: string): EditRow => { const r = row({ id, kind: kind as never, versions: [], state: "working" }); edits[id] = r; return r; };
  const table = new MemoryTable<RecipeRow>();
  const d: RecipeDeps = {
    table,
    cinema: {
      picture: async (_u: string, a: any) => { asked.push({ what: "picture", o: a }); await gate; if (fail) throw fail; const id = `new${++n}`; pics.set(id, { id, type: "image/png" }); return { id, type: "image/png", note: null }; },
      create: async (_u: string, a: any) => { asked.push({ what: "film", o: a }); return { film: { id: "f2" } }; },
      madeFilm: async (_u: string, id: string) => (id === "f2" ? { id, title: "Second" } : null),
    } as never,
    edits: o.edits === false ? null : {
      get: async (_u: string, id: string) => edits[id] ?? null,
      song: async (_u: string, a: any) => { asked.push({ what: "song", o: a }); return made("s2", "sound"); },
      animate: async (_u: string, of: any, a: any) => { asked.push({ what: "move", o: { of, ...a } }); return made("m2", "video"); },
      apply: async (_u: string, from: string, id: string, a: any) => { asked.push({ what: "apply", o: { from, id, ...a } }); return made("e2", "image"); },
      change: async (_u: string, id: string, a: any) => { asked.push({ what: "change", o: { id, ...a } }); return edits[id] ?? made(id, "image"); },
      shownFile: async () => ({ kind: "image", bytes: Buffer.from("shown"), type: "image/png" }),
    } as never,
    film: async (_u, id) => (id === "f1" ? film : null),
    pictureOf: async (u, id) => (u === "u1" ? pics.get(id) ?? null : null),
    upload: async (_u, id) => (({ logo: ["image", "image/png"], photo: ["image", "image/jpeg"], clip: ["video", "video/mp4"] } as Record<string, [string, string]>)[id] ? {
      key: id, kind: ({ logo: "image", photo: "image", clip: "video" } as never)[id], type: "image/png", name: id, bytes: async () => Buffer.from(id) } as never : null),
    files: { put: async (k, b) => { files.set(k, b); }, get: async (k) => files.get(k) ?? null, drop: async (k) => { files.delete(k); }, key: recipeKey },
    think: () => (async (a: never) => (o.think ?? (async (q: { purpose: string }) => ({ json: q.purpose === "cinema.recipe.read" ? { name: "Festival poster", blanks: [{ was: "Diwali", ask: "Occasion" }, { was: "Riya", ask: "Who for" }] } : { words: "rewritten request" }, text: "", usd: 0.01 })))(a)) as never,
    allowed: async () => o.ai !== false, charge: (_u, usd) => { charged.push(usd); }, asPerson: (_u, w) => w(), filmsOn: () => o.films !== false,
    publish: () => undefined, notify: async (_u, r) => { told.push(r.name); }, now: () => clock.t, ...(o.patience ? { patience: o.patience } : {}),
  };
  const s = new RecipeService(d);
  return { s, table, files, asked, told, charged, clock, pics, edits, mine: () => [...files.keys()].filter((k) => k.includes("/recipes/")), failWith: (e: Error) => { fail = e; }, hold: () => { let go!: () => void; gate = new Promise((r) => { go = r; }); return go; } };
}

describe("keeping one", () => {
  it("the same thing kept twice is one recipe, with a copy of its look of its own", async () => {
    const d = shop();
    const r = await d.s.save("u1", "picture", "p1");
    expect(r).toMatchObject({ kind: "picture", name: "Festival poster", blanks: [{ key: "b1", was: "Diwali" }], used: 0 });
    expect((await d.s.save("u1", "picture", "p1")).id).toBe(r.id);
    // Opened at the desk and not changed, it is still that picture.
    expect((await d.s.save("u1", "edit", "p1open")).id).toBe(r.id);
    expect(await d.s.list("u1")).toHaveLength(1);
    expect(d.charged).toEqual([0.01]);
    expect(d.mine()).toEqual([r.cover]);
    expect(r.cover).not.toBe("k/p1");
    d.files.delete("k/p1");
    expect(d.files.get(r.cover)?.toString()).toBe("poster");
    await d.s.remove("u1", r.id);
    expect(d.mine()).toEqual([]);
    await expect(d.s.get("u1", r.id)).rejects.toThrow(/isn't there/);
  });

  it("only what is theirs, and only so many", async () => {
    const d = shop();
    await expect(d.s.save("u2", "picture", "p1")).rejects.toMatchObject({ status: 404 });
    const r = await d.s.save("u1", "picture", "p1");
    await expect(d.s.get("u2", r.id)).rejects.toMatchObject({ status: 404 });
    await expect(d.s.make("u2", r.id, {})).rejects.toMatchObject({ status: 404 });
    await expect(d.s.remove("u2", r.id)).rejects.toMatchObject({ status: 404 });
    for (let i = 1; i < RECIPES_MOST; i++) await d.table.insert({ ...r, id: `x${i}`, origin: `picture:x${i}`, name: `n${i}` });
    await expect(d.s.save("u1", "film", "f1")).rejects.toThrow(/the most there can be/);
  });

  it("a film's people go with it, and an edit's logo, each as its own copy", async () => {
    const d = shop();
    const f = await d.s.save("u1", "film", "f1");
    const kept = f.keep!.bible.characters[0]!.ref!;
    expect(kept).toContain("/recipes/");
    expect(d.files.get(kept)?.toString()).toBe("ravi");
    const e = await d.s.save("u1", "edit", "e1");
    expect(e.settings.files![0]).toMatch(/^kept:u\/u1\/cinema\/recipes\/.+\/file-1-image\.png$/);
    expect(needs(e)).toBe("image");
    expect(e.blanks).toEqual([]);
    // Read back only for the person whose folder it is in, and nothing else of theirs by that road.
    const up = uploads(null, { file: async (k) => d.files.get(k) ?? null });
    expect(await up("u1", e.settings.files![0]!)).toMatchObject({ kind: "image", type: "image/png" });
    expect((await (await up("u1", e.settings.files![0]!))!.bytes())!.toString()).toBe("logo");
    expect(await up("u2", e.settings.files![0]!)).toBeNull();
    expect(await up("u1", `kept:${f.cover}`)).toBeNull();
    expect(await up("u1", `kept:${pictureKey("u1", "p1", "image/png")}`)).toBeNull();
    await d.s.forAccountDelete("u1");
    expect(d.mine()).toEqual([]);
    expect(await d.s.list("u1")).toEqual([]);
  });

  it("with no model to ask, or one that takes too long, it is kept under its first words", async () => {
    expect(await shop({ ai: false }).s.save("u1", "picture", "p1")).toMatchObject({ name: "a Diwali poster for my", blanks: [] });
    const slow = shop({ patience: 20, think: () => new Promise(() => undefined) });
    expect(await slow.s.save("u1", "picture", "p1")).toMatchObject({ name: "a Diwali poster for my", blanks: [] });
  });

  it("two are never called the same, and a name finds the one they mean", async () => {
    const d = shop();
    const a = await d.s.save("u1", "picture", "p1"), b = await d.s.save("u1", "film", "f1");
    expect([a.name, b.name]).toEqual(["Festival poster", "Festival poster 2"]);
    d.clock.t += 1000;
    await d.s.rename("u1", b.id, "  Chai   ad ");
    expect((await d.s.find("u1", "the chai ad!"))?.id).toBe(b.id);
    expect((await d.s.find("u1", "poster"))?.id).toBe(a.id);
    expect(await d.s.find("u1", "birthday")).toBeNull();
    await expect(d.s.rename("u1", b.id, "  ")).rejects.toThrow(/name/);
    expect(await d.s.names("u1")).toEqual(["Chai ad", "Festival poster"]);
    // Made last, it is told of first.
    d.clock.t += 1000;
    await d.s.make("u1", a.id, { wait: true });
    expect((await d.s.names("u1"))[0]).toBe("Festival poster");
  });
});

describe("making it again", () => {
  it("a picture: the blanks filled, the look with it, made behind the page and told of", async () => {
    const d = shop();
    const r = await d.s.save("u1", "picture", "p1");
    const go = d.hold();
    const got = await d.s.make("u1", r.id, { values: { b1: "Holi" } });
    expect(got).toMatchObject({ say: expect.stringMatching(/about a minute/), row: { makes: [{ state: "making" }] } });
    expect(await d.s.shown((await d.s.get("u1", r.id)))).toMatchObject([{ on: "picture", state: "making" }]);
    go();
    await d.s.settled();
    expect(d.asked).toEqual([{ what: "picture", o: { words: POSTER.replace("Diwali", "Holi"), like: r.cover } }]);
    expect(d.told).toEqual(["Festival poster"]);
    const now = await d.s.get("u1", r.id);
    expect(now).toMatchObject({ used: 1, makes: [{ state: "there", ref: "picture:new1" }], words: POSTER });
    expect(await d.s.shown(now)).toMatchObject([{ on: "picture", state: "there", id: "new1" }]);
    // Deleted since, it is not shown; the recipe is as it was.
    d.pics.delete("new1");
    expect(await d.s.shown(now)).toEqual([]);
  });

  it("one that failed says why in the engine's own words, and one a stopped server lost says so", async () => {
    const d = shop();
    const r = await d.s.save("u1", "picture", "p1");
    d.failWith(Object.assign(new Error("You've made today's pictures."), { status: 429 }));
    await d.s.make("u1", r.id, {});
    await d.s.settled();
    expect(await d.s.shown(await d.s.get("u1", r.id))).toMatchObject([{ state: "failed", why: "You've made today's pictures." }]);
    expect(d.told).toEqual([]);
    expect((await d.s.get("u1", r.id)).used).toBe(0);
    await d.table.update({ id: r.id }, { makes: [{ id: "m", at: d.clock.t - 3_600_000, state: "making", ref: "" }] });
    expect(await d.s.shown(await d.s.get("u1", r.id))).toMatchObject([{ state: "failed", why: expect.stringMatching(/Make it again/) }]);
    // Waited for (the talk), the refusal is the answer.
    await expect(d.s.make("u1", r.id, { wait: true })).rejects.toThrow("You've made today's pictures.");
  });

  it("anything else different is written into the request, and only charged when a model was asked", async () => {
    const d = shop();
    const r = await d.s.save("u1", "picture", "p1");
    const got = await d.s.make("u1", r.id, { say: "in blue", wait: true });
    expect(got).toMatchObject({ say: "Here it is.", image: { id: "new1", type: "image/png" } });
    expect(d.asked[0]!.o.words).toBe("rewritten request");
    expect(d.charged).toEqual([0.01, 0.01]);
  });

  it("one made of a photo asks for a photo, and takes the one they sent", async () => {
    const d = shop();
    const r = await d.s.save("u1", "picture", "face");
    expect(needs(r)).toBe("image");
    await expect(d.s.make("u1", r.id, {})).rejects.toThrow(/needs a picture of yours/);
    await expect(d.s.make("u1", r.id, { files: ["clip"] })).rejects.toThrow(/is for a picture/);
    await d.s.make("u1", r.id, { files: ["clip", "photo"], wait: true });
    expect(d.asked[0]!.o.photos).toEqual([{ url: `data:image/png;base64,${Buffer.from("photo").toString("base64")}`, type: "image/png" }]);
    await d.s.make("u1", r.id, { target: { from: "edit", id: "e1", kind: "image", sent: false, near: true }, wait: true });
    expect(d.asked[1]!.o.photos[0].url).toContain(Buffer.from("shown").toString("base64"));
  });

  it("a film carries its look, a song its length and words, and an edit goes onto the file they give", async () => {
    const d = shop();
    const f = await d.s.save("u1", "film", "f1"), song = await d.s.save("u1", "edit", "s1"), e = await d.s.save("u1", "edit", "e1");
    // The thing in the talk is nothing to do with one that is made new.
    expect(await d.s.make("u1", f.id, { target: { from: "picture", id: "p1", kind: "image", sent: false, near: true } })).toMatchObject({ ref: "film:f2", row: { used: 1 } });
    expect(d.asked[0]).toMatchObject({ what: "film", o: { idea: "a chai ad", length: 12, aspect: "9:16", lane: "short", voice: "Kore", language: "hi", like: { rhythm: [expect.any(String)] } } });
    expect(await d.s.make("u1", song.id, { values: { b1: "Kabir" } })).toMatchObject({ ref: "edit:sound:s2:1" });
    expect(d.asked[1]).toEqual({ what: "song", o: { words: "a birthday song for Kabir", instrumental: false, seconds: 60 } });
    expect(await d.s.make("u1", e.id, { files: ["photo"] })).toMatchObject({ ref: "edit:image:e2:2", say: "On it." });
    expect(d.asked[2]).toEqual({ what: "apply", o: { from: "upload", id: "photo", ops: [{ do: "place", file: 1 }], files: e.settings.files } });
    expect(await d.s.shown(await d.s.get("u1", song.id))).toMatchObject([{ on: "edit", edit: { id: "s2" } }]);
    expect(await d.s.shown(await d.s.get("u1", f.id))).toMatchObject([{ on: "film", film: { title: "Second" } }]);
  });

  it("what is switched off is refused in words", async () => {
    const d = shop({ films: false });
    await expect(d.s.make("u1", (await d.s.save("u1", "film", "f1")).id, {})).rejects.toThrow(/switched off/);
    const no = shop({ edits: false });
    await expect(no.s.save("u1", "edit", "s1")).rejects.toMatchObject({ status: 404 });
  });

  it("asked for by name: the one they mean, or the names there are", async () => {
    const d = shop();
    await d.s.save("u1", "picture", "p1");
    const port = recipePort(d.s), o = { change: "", files: [], target: null };
    expect(await port.names("u1")).toEqual(["Festival poster"]);
    expect(await port.make("u1", { ...o, name: "festival poster" })).toMatchObject({ image: { id: "new1" } });
    await expect(port.make("u1", { ...o, name: "invoice" })).rejects.toThrow(/no recipe called “invoice”. Yours: Festival poster/);
  });
});
