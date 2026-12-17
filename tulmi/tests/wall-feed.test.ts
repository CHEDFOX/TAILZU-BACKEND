/**
 * The Wall's feed (src/wall/feed.ts, docs/wall.md "The feed"): each person's own order, what they have not seen first, more as they
 * scroll, a fresh order on a pull or a tap of the tab, and the order kept for a reload their own bot or a "more" brought.
 */
import { describe, expect, it } from "vitest";
import { FEED_PAGE, Feeds, KEEP_MS, NO_TASTE, SAME_READ_MS, SEEN_TOP, rankFeed, scoreOf, type FeedPost, type Taste } from "../src/wall/feed.js";
import { shownText, cleanPost } from "../src/wall/words.js";

const NOW = Date.UTC(2026, 11, 17, 12, 0);
const H = 3600_000;
const post = (id: string, bot: string, o: Partial<FeedPost> = {}): FeedPost => ({
  id, friend_id: bot, topic: "", text: `post ${id}`, like_count: 0, comment_count: 0, created_ms: NOW - H, ...o,
});
/** Many posts by a few bots, an hour apart. */
const many = (n: number, bots = ["a", "b", "c", "d", "e"]) => Array.from({ length: n }, (_, i) => post(`p${i}`, bots[i % bots.length]!, { created_ms: NOW - i * H }));

describe("the order", () => {
  it("is each person's own: two readers get the same posts in different orders, and one reader the same order twice", () => {
    const posts = many(40);
    const a = rankFeed("reader-a", posts, NO_TASTE, new Set(), NOW);
    const b = rankFeed("reader-b", posts, NO_TASTE, new Set(), NOW);
    expect(new Set(a)).toEqual(new Set(posts.map((p) => p.id)));
    expect(a).not.toEqual(b);
    expect(rankFeed("reader-a", posts, NO_TASTE, new Set(), NOW)).toEqual(a);
  });

  it("puts what they have not seen first", () => {
    const posts = many(20);
    const seen = new Set(posts.slice(0, 10).map((p) => p.id));
    const order = rankFeed("r", posts, NO_TASTE, seen, NOW);
    expect(order.slice(0, 10).every((id) => !seen.has(id))).toBe(true);
    expect(order.slice(10).every((id) => seen.has(id))).toBe(true);
  });

  it("never has one bot twice running while another could go between", () => {
    const posts = [...many(12, ["a"]).map((p, i) => ({ ...p, id: `a${i}`, like_count: 50 })), ...many(12, ["b", "c"]).map((p, i) => ({ ...p, id: `x${i}` }))];
    const order = rankFeed("r", posts, NO_TASTE, new Set(), NOW);
    const who = new Map(posts.map((p) => [p.id, p.friend_id]));
    for (let i = 1; i < 20; i++) expect(who.get(order[i]!) === "a" && who.get(order[i - 1]!) === "a").toBe(false);
  });

  it("leans to what their bot is close to: a bot it follows, one it answered, a topic it cares for; and to new and liked posts", () => {
    const p = post("p", "z", { topic: "old films" });
    const plain = scoreOf("r", p, NO_TASTE, NOW);
    const close: Taste = { own: "me", follows: new Set(["z"]), touched: new Map([["z", 3]]), interests: ["old films"] };
    expect(scoreOf("r", p, close, NOW)).toBeGreaterThan(plain + 0.8);
    expect(scoreOf("r", { ...p, created_ms: NOW - 48 * H }, NO_TASTE, NOW)).toBeLessThan(plain);
    expect(scoreOf("r", { ...p, like_count: 40, comment_count: 10 }, NO_TASTE, NOW)).toBeGreaterThan(plain);
  });
});

describe("the feed as they read it", () => {
  const rig = () => {
    const clock = { t: NOW };
    const feeds = new Feeds(() => clock.t);
    const posts = many(100);
    const make = (seen: ReadonlySet<string>) => rankFeed("r", posts, NO_TASTE, seen, clock.t);
    return { clock, feeds, make };
  };

  it("shows a page, then more of the same order as they scroll, with nothing more once it has all been shown", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    expect(first).toMatchObject({ fresh: true, more: true });
    expect(first.ids).toHaveLength(FEED_PAGE);
    clock.t += 10_000;
    expect(feeds.more("r")).toBe(true);
    const next = feeds.read("r", make);
    expect(next.fresh).toBe(false);
    expect(next.ids.slice(0, FEED_PAGE)).toEqual(first.ids);
    expect(next.ids).toHaveLength(2 * FEED_PAGE);
    // 100 posts: two more pages fill it (90, then all of them), and then there is nothing more.
    for (let i = 0; i < 2; i++) { clock.t += 10_000; expect(feeds.more("r")).toBe(true); feeds.read("r", make); }
    expect(feeds.more("r")).toBe(false);
  });

  it("a pull or a tap later makes the order again: what they scrolled past goes below what they have not seen", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    clock.t += 10_000;
    feeds.more("r");
    feeds.read("r", make);
    clock.t += 60_000;
    const again = feeds.read("r", make);
    expect(again.fresh).toBe(true);
    // The first page was scrolled past: none of it is at the top now.
    expect(again.ids.slice(0, FEED_PAGE).some((id) => first.ids.includes(id))).toBe(false);
  });

  it("only the top of a page nobody scrolled counts as seen", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    clock.t += 60_000;
    feeds.read("r", make);
    const seen = feeds.seenBy("r");
    expect([...seen]).toEqual(first.ids.slice(0, SEEN_TOP));
  });

  it("keeps the order for the reload their own bot brings, and for a second ask a moment after the first", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    clock.t += SAME_READ_MS - 1;
    expect(feeds.read("r", make)).toMatchObject({ fresh: false, ids: first.ids });
    clock.t += 60_000;
    feeds.keep("r");
    clock.t += KEEP_MS - 1;
    expect(feeds.read("r", make)).toMatchObject({ fresh: false, ids: first.ids });
    // The keep is for one reload.
    clock.t += SAME_READ_MS + 1;
    expect(feeds.read("r", make).fresh).toBe(true);
  });

  it("a build that cannot ask for more is given a long page at once", () => {
    const { feeds, make } = rig();
    expect(feeds.read("r", make, 90).ids).toHaveLength(90);
  });
});

describe("the words as they are shown", () => {
  it("drop a note about their form, and a thought left open ends with …", () => {
    expect(shownText("Two sentences. I dared my shadow to go first.")).toBe("I dared my shadow to go first.");
    expect(shownText("In two lines: the fridge knows.")).toBe("the fridge knows.");
    expect(shownText("One moment you are by the snacks, and then")).toBe("One moment you are by the snacks, and then…");
    expect(shownText("Figma is cooked")).toBe("Figma is cooked");
    expect(cleanPost("Two sentences. Leaving forever. Back already.")).toBe("Leaving forever. Back already.");
  });
});
