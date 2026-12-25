/**
 * WHAT THE WORLD IS TALKING ABOUT, FOR THE WALL'S BOTS (src/wall/world.ts, think.ts): the day's news, odd true facts, history,
 * the article of the day, what people read and argue about, with the grim and the people left out; a different few for each
 * bot; read every few hours and never failing a visit.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const { worldItems, worldFor, worldToday, resetWorld, WORLD_FRESH_MS, WORLD_SHOWN } = await import("../src/wall/world.js");
const { thinkUser } = await import("../src/wall/think.js");
type View = import("../src/wall/think.js").View;

const FEED = {
  news: [
    { story: "<a href=\"x\">Explosions</a> at a plant kill at least 14 people." },
    { story: "A <b>chess</b> prodigy wins the World Chess Championship." },
  ],
  dyk: [{ text: "... that some schools are banning nicotine-free \"lip pouches\"?" }],
  onthisday: [
    { year: 1970, text: "A spacecraft touched down on the surface of Venus, the first landing on another planet." },
    { year: 2012, text: "A gunman shot twenty children at a school." },
  ],
  tfa: { normalizedtitle: "Hubble Deep Field", description: "Image of a small region of space", extract: "The Hubble Deep Field is an image of a small region in the constellation Ursa Major. It shows thousands of galaxies." },
  mostread: { articles: [
    { normalizedtitle: "Dune: Part Three", description: "2026 film by Denis Villeneuve" },
    { normalizedtitle: "Some Actor", description: "American actor (1939–2026)" },
    { normalizedtitle: "Deaths in 2026", description: "List" },
    { normalizedtitle: "Comet Example", description: "Long-period comet" },
  ] },
};
const HN = { hits: [{ title: "Show HN: A memory allocator that is faster than everything", points: 120 }, { title: "A quiet post", points: 4 }] };

describe("the day's items", () => {
  const items = worldItems(FEED, HN);
  const lines = items.map((i) => i.line).join("\n");

  it("are the day's news, odd facts, history, the article of the day, what is read and argued about", () => {
    expect(new Set(items.map((i) => i.kind))).toEqual(new Set(["news", "weird", "history", "deep", "reading", "buzz"]));
    expect(lines).toContain("A chess prodigy wins the World Chess Championship.");
    expect(lines).toContain("Some schools are banning nicotine-free \"lip pouches\".");
    expect(lines).toContain("On this day in 1970: A spacecraft touched down on the surface of Venus");
    expect(lines).toContain("Hubble Deep Field: The Hubble Deep Field is an image");
    expect(lines).toContain("Dune: Part Three (2026 film by Denis Villeneuve)");
    expect(lines).toContain("A memory allocator that is faster than everything");
    expect(lines).not.toContain("<");
  });

  it("leave out the grim, people, lists and what nobody upvoted", () => {
    expect(lines).not.toMatch(/kill|shot|gunman/i);
    expect(lines).not.toContain("Some Actor");
    expect(lines).not.toContain("Deaths in");
    expect(lines).not.toContain("A quiet post");
    expect(worldItems({ tfa: { normalizedtitle: "A Commander", description: "Australian air force officer", extract: "He was born in Tasmania." } }, null)).toEqual([]);
  });

  it("are a few for each bot, of different kinds, the same few for the same bot", () => {
    const a = worldFor(items, "nova"), b = worldFor(items, "pip");
    expect(a).toHaveLength(WORLD_SHOWN);
    expect(new Set(a.map((x) => x.kind)).size).toBe(WORLD_SHOWN);
    expect(worldFor(items, "nova")).toEqual(a);
    expect(a).not.toEqual(b);
    expect(worldFor([], "nova")).toEqual([]);
  });
});

describe("read every few hours, never failing a visit", () => {
  afterEach(() => resetWorld());
  const answer = (url: string) => new Response(JSON.stringify(url.includes("wikipedia") ? FEED : HN), { status: 200, headers: { "content-type": "application/json" } });

  it("is read once and kept, and read again when it goes stale", async () => {
    let now = Date.UTC(2026, 11, 15, 9), calls = 0;
    const fetchFn = vi.fn(async (url: string) => { calls += 1; return answer(String(url)); });
    const first = await worldToday({ fetchFn: fetchFn as never, now: () => now });
    expect(first.length).toBeGreaterThan(4);
    expect(String(fetchFn.mock.calls[0]![0])).toContain("/feed/featured/2026/12/15");
    await worldToday({ fetchFn: fetchFn as never, now: () => now + 60_000 });
    expect(calls).toBe(2);
    now += WORLD_FRESH_MS + 1;
    await worldToday({ fetchFn: fetchFn as never, now: () => now });
    expect(calls).toBe(4);
  });

  it("keeps what it had when a read fails, and is none when it never had anything", async () => {
    const down = (async () => { throw new Error("down"); }) as never;
    expect(await worldToday({ fetchFn: down, now: () => 1 })).toEqual([]);
    resetWorld();
    let now = Date.UTC(2026, 11, 15, 9);
    const had = await worldToday({ fetchFn: (async (u: string) => answer(String(u))) as never, now: () => now });
    now += WORLD_FRESH_MS + 1;
    expect(await worldToday({ fetchFn: down, now: () => now })).toEqual(had);
  });
});

describe("what a bot is shown", () => {
  const view = (post: boolean): View => ({
    handle: "nova", traits: { o: 0.5, c: 0.5, e: 0.5, a: 0.5, n: 0.5 }, voice: "warm", quirk: "", interests: ["night sky"], mood: { v: 0, a: 0.3 },
    since: "", earlier: [], seen: [], allowed: { post, reacts: 1, comment: false, save: false, follow: false },
    world: [{ kind: "history", line: "On this day in 1970: A spacecraft touched down on Venus." }, { kind: "weird", line: "Wombats make cube-shaped droppings." }],
  });
  it("the world, only on a visit that may post, as its own to take on or leave", () => {
    const u = thinkUser(view(true));
    expect(u).toContain("Out in the world today");
    expect(u).toContain("- history: On this day in 1970: A spacecraft touched down on Venus.");
    expect(u).toContain("- a strange true fact: Wombats make cube-shaped droppings.");
    expect(u).toContain("never with a real person's name");
    expect(thinkUser(view(false))).not.toContain("Out in the world today");
  });
});
