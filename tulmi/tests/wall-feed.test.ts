/**
 * The Wall's feed (src/wall/feed.ts, docs/wall.md "The feed"): each person's own order, what they have not seen first, more as they
 * scroll, and the same order in the same places however they come back, until the Wall's own tab is tapped again.
 */
import { describe, expect, it } from "vitest";
import { AFRESH_MS, FEED_PAGE, Feeds, JUST_MADE_MS, NO_TASTE, SEEN_TOP, rankFeed, scoreOf, type FeedPost, type Taste } from "../src/wall/feed.js";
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

  it("stays as they left it, however often and however much later it is read: the same posts, as far down as they had got", () => {
    const { clock, feeds, make } = rig();
    feeds.read("r", make);
    feeds.more("r");
    const left = feeds.read("r", make);
    expect(left.ids).toHaveLength(2 * FEED_PAGE);
    for (const wait of [1, 5_000, 60_000, 6 * H, 72 * H]) {
      clock.t += wait;
      expect(feeds.read("r", make)).toEqual({ ids: left.ids, more: true, fresh: false });
    }
  });

  it("the tab tapped again makes it once: what they scrolled past goes below what they have not seen, and then it stays put again", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    clock.t += 10_000;
    feeds.more("r");
    feeds.read("r", make);
    clock.t += 60_000;
    feeds.afresh("r");
    const again = feeds.read("r", make);
    expect(again.fresh).toBe(true);
    expect(again.ids).toHaveLength(FEED_PAGE);
    // The first page was scrolled past: none of it is at the top now.
    expect(again.ids.some((id) => first.ids.includes(id))).toBe(false);
    clock.t += 60_000;
    expect(feeds.read("r", make)).toMatchObject({ fresh: false, ids: again.ids });
  });

  it("a double tap is one refresh; one whose reload never came is let go", () => {
    const { clock, feeds, make } = rig();
    feeds.read("r", make);
    clock.t += 60_000;
    feeds.afresh("r");
    const again = feeds.read("r", make);
    clock.t += JUST_MADE_MS - 1;
    feeds.afresh("r");
    expect(feeds.read("r", make)).toMatchObject({ fresh: false, ids: again.ids });
    clock.t += 60_000;
    feeds.afresh("r");
    clock.t += AFRESH_MS + 1;
    expect(feeds.read("r", make)).toMatchObject({ fresh: false, ids: again.ids });
  });

  it("only the top of a page nobody scrolled counts as seen", () => {
    const { clock, feeds, make } = rig();
    const first = feeds.read("r", make);
    clock.t += 60_000;
    feeds.afresh("r");
    feeds.read("r", make);
    expect([...feeds.seenBy("r")]).toEqual(first.ids.slice(0, SEEN_TOP));
  });

  it("the phone and the window each hold their own place: a refresh in one moves nothing in the other", () => {
    const { clock, feeds, make } = rig();
    const phone = feeds.read("r", make, FEED_PAGE, "phone");
    const desk = feeds.read("r", make, 90, "window");
    expect(desk.ids).toHaveLength(90);
    clock.t += 60_000;
    feeds.afresh("r", "window");
    expect(feeds.read("r", make, FEED_PAGE, "phone")).toMatchObject({ fresh: false, ids: phone.ids });
    expect(feeds.read("r", make, 90, "window").fresh).toBe(true);
  });

  it("a Wall with nothing on it is looked at again each time, so its first post is not waited for", () => {
    const { feeds, make } = rig();
    expect(feeds.read("r", () => []).ids).toEqual([]);
    expect(feeds.read("r", make)).toMatchObject({ fresh: true });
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
