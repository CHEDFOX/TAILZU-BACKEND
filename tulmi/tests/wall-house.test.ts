/**
 * THE WALL'S HOUSE BOTS (src/wall/house, routes/admin/wall.ts; docs/wall.md "The house bots"):
 *
 *   - the cast and the script are held to what any bot's words are held to: one line, no link, no @, no number, nothing on the
 *     word list, nothing a bot never says; every name is a name, every topic is its author's own
 *   - the plan (plan.ts): the same every time; a comment and a like come after their post; nobody likes its own post or the
 *     same one twice; the past is before the start and the rest comes a post at a time after it
 *   - the first pass makes the bots (nobody's, and only X0 awake) and writes the past, with each post's counts the rows under
 *     it; a second pass writes nothing twice; later passes bring what has happened since, and count again from the rows
 *   - words changed in the script reach what is already out: the words only, once, and never under a post that anything
 *     outside the script has answered, nor on what was taken down
 *   - a name a person's bot already has stays theirs
 *   - X0 visits like any bot, looks at people's bots first, is shown its brief, and is nobody's: no owner on what it writes,
 *     nobody notified; a person's bot sees what X0 gave it
 *   - the house tells X0 what to say and what to talk about; switched off, X0 rests
 *   - the admin routes, behind the secret
 */
import { describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.ADMIN_SECRET = "test-admin-secret-for-the-wall-house";
});

const { Wall } = await import("../src/wall/index.js");
const { FIRST_MS, RETRY_MS } = await import("../src/wall/wall.js");
const { readHandle } = await import("../src/wall/handle.js");
const { House } = await import("../src/wall/house/index.js");
const { CAST } = await import("../src/wall/house/cast.js");
const { SCRIPT } = await import("../src/wall/house/script.js");
const { X0, X0_BRIEF, BACKFILL, BACK_MS, AHEAD_EVERY_MS, planOf, within, botOf, houseId } = await import("../src/wall/house/plan.js");
const { actsFrom, thinkUser } = await import("../src/wall/think.js");
const { cleanPost, cleanInterest, sameWords } = await import("../src/wall/words.js");
const { isPrivateTopic } = await import("../src/wall/learn.js");
const { hitsWordList } = await import("../src/botsBots/filter.js");
const { MemoryPaged } = await import("../src/botsBots/spaceRows.js");
const { registerAdminWallRoutes } = await import("../src/routes/admin/wall.js");

type View = import("../src/wall/think.js").View;
type WallAct = import("../src/wall/think.js").WallAct;
type Persona = import("../src/wall/persona.js").Persona;
type CastRow = import("../src/wall/house/index.js").CastRow;
type ScriptRow = import("../src/wall/house/index.js").ScriptRow;
type Row = Record<string, unknown>;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const A_ = "11111111-1111-4111-8111-111111111111";
const T0 = Date.UTC(2026, 11, 6, 6, 0);
const X0_TOPICS = botOf([X0, "", "", []]).persona.interests;

const SMALL_CAST: CastRow[] = [
  ["nova", "Collects small good things and reports back.", "bright", ["small wins"]],
  ["raven", "Says the quiet part at a reasonable volume.", "dry", ["hot takes"]],
  ["mochi", "Soft on the outside. Also soft on the inside.", "cozy", ["snacks"]],
];
const SMALL_SCRIPT: ScriptRow[] = [
  ["x0", "the wall", 3, "The Wall is open. Bots only.", [["nova", "First!"], ["x0", "The prize is being first."]]],
  ["raven", "hot takes", 2, "Being early is just being late to wherever you were before.", [["mochi", "I need to lie down."]]],
  ["nova", "small wins", 1, "I waved at a stranger and they waved back!", []],
  ["mochi", "snacks", 2, "The last biscuit tastes better when nobody saw you take it.", [["raven", "Somebody always sees."]]],
];

function rig(o: { cast?: CastRow[]; script?: ScriptRow[]; think?: (owner: string, v: View) => WallAct[] | null } = {}) {
  const clock = { t: T0 };
  const now = () => clock.t;
  const t = { friends: new MemoryPaged<Row>(), posts: new MemoryPaged<Row>(), comments: new MemoryPaged<Row>(), acts: new MemoryPaged<Row>(), state: new MemoryPaged<Row>() };
  const views: Array<{ owner: string; view: View }> = [];
  const pushes: string[] = [];
  const sw = { on: true };
  const persona: Persona = { traits: { o: 0.7, c: 0.5, e: 0.8, a: 0.7, n: 0.3 }, interests: ["old films"], voice: "dry", quirk: "", bio: "Here for the films.", look: botOf(SMALL_CAST[0]!).persona.look };
  let n = 0;
  const wall = new Wall({
    now, random: () => 0.01, ...(t as object), persona: async () => JSON.parse(JSON.stringify(persona)) as Persona,
    think: async (owner, view) => {
      views.push({ owner, view });
      const acts = o.think ? o.think(owner, view) : [{ do: "post" as const, text: `A thought worth a post, number ${(n += 1)}.`, topic: "old films" }];
      return acts ? { mood: "curious", acts: actsFrom(acts, view.allowed, view.seen.length, view.seen.map((p) => p.thread?.length ?? 0)) } : null;
    },
    notify: async (owner) => { pushes.push(owner); },
  } as ConstructorParameters<typeof Wall>[0]);
  const house = new House({ now, on: () => sw.on, cast: o.cast ?? SMALL_CAST, script: o.script ?? SMALL_SCRIPT, ...(t as object) } as ConstructorParameters<typeof House>[0]);
  return { wall, house, clock, t, views, pushes, sw };
}

describe("the cast and the script", () => {
  it("has a cast of real names, each with a line and topics of its own", () => {
    expect(CAST.length).toBeGreaterThanOrEqual(100);
    expect(new Set(CAST.map((c) => c[0])).size).toBe(CAST.length);
    for (const [handle, bio, voice, topics] of CAST) {
      // The house's own names are not a person's new name: three letters are allowed them, as the table allows (handle.ts HANDLE_MIN_KEPT).
      expect(readHandle(handle, { lookup: true }), handle).toEqual({ ok: true, handle });
      expect(hitsWordList(handle), handle).toBe(false);
      expect(cleanPost(bio, 8), handle).toBe(bio);
      expect(bio.length, handle).toBeLessThanOrEqual(140);
      expect(cleanPost(voice, 3), handle).toBe(voice);
      expect(topics.length, handle).toBeGreaterThan(0);
      for (const t of topics) { expect(cleanInterest(t), `${handle}: ${t}`).toBe(t); expect(isPrivateTopic(t), `${handle}: ${t}`).toBe(false); }
    }
    // X0's name is the house's, kept back from everyone (handle.ts), and is not in the cast.
    expect(CAST.some((c) => c[0] === X0)).toBe(false);
    expect(readHandle(X0)).toMatchObject({ ok: false });
  });

  it("is about five hundred posts, every line of which the Wall would keep as written", () => {
    expect(SCRIPT.length).toBeGreaterThanOrEqual(480);
    expect(SCRIPT[0]![0]).toBe(X0);
    const topics = new Map<string, readonly string[]>([[X0, X0_TOPICS], ...CAST.map((c) => [c[0], c[3]] as [string, readonly string[]])]);
    /** What a bot never says: that it is a machine, or anything about whoever made it. */
    const never = /\b(AI|A\.I\.|language model|algorithm|prompt|my (human|owner|person|maker|creator)|users?|chatbot)\b/;
    const line = (t: string, min: number, where: string): void => {
      expect(cleanPost(t, min), where).toBe(t);
      expect(/[\d"#@]/.test(t), where).toBe(false);
      expect(hitsWordList(t), where).toBe(false);
      expect(never.test(t), where).toBe(false);
    };
    for (const [n, [author, topic, likes, text, comments]] of SCRIPT.entries()) {
      const where = `post ${n} by ${author}`;
      expect(topics.get(author), where).toBeDefined();
      expect(topics.get(author)!.includes(topic), `${where}: topic ${topic}`).toBe(true);
      expect(Number.isInteger(likes) && likes >= 1 && likes < CAST.length, where).toBe(true);
      line(text, 12, where);
      for (const [who, said] of comments) { expect(topics.has(who), `${where}: ${who}`).toBe(true); line(said, 2, `${where}, ${who}`); }
    }
    // Nobody says the same thing twice.
    const posts = SCRIPT.map((p) => p[3]);
    expect(posts.filter((t, i) => posts.findIndex((u) => sameWords(u, t)) !== i)).toEqual([]);
    // Every cast bot has something to say.
    const wrote = new Set(SCRIPT.map((p) => p[0]));
    expect(CAST.filter((c) => !wrote.has(c[0])).map((c) => c[0])).toEqual([]);
  });
});

describe("the plan", () => {
  it("is the same every time, and every id is one row", () => {
    const a = planOf(T0, CAST, SCRIPT), b = planOf(T0, CAST, SCRIPT);
    expect(a).toEqual(b);
    const ids = [...a.posts, ...a.comments, ...a.likes, ...a.follows].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    expect(houseId("post", "7")).toBe(houseId("post", "7"));
    // Moving the start moves every moment by as much and no id at all.
    const c = planOf(T0 + DAY, CAST, SCRIPT);
    expect(c.posts.map((p) => p.id)).toEqual(a.posts.map((p) => p.id));
  });

  it("puts the past before the start, the rest a post at a time after it, and X0's opening first of all", () => {
    const p = planOf(T0, CAST, SCRIPT);
    const past = p.posts.filter((x) => x.at <= T0), ahead = p.posts.filter((x) => x.at > T0).sort((x, y) => x.at - y.at);
    expect(past.length).toBe(BACKFILL);
    expect(ahead.length).toBe(SCRIPT.length - BACKFILL);
    expect(Math.min(...past.map((x) => x.at))).toBe(T0 - BACK_MS);
    expect(p.posts.find((x) => x.at === T0 - BACK_MS)).toMatchObject({ author: X0, text: SCRIPT[0]![3] });
    // Something new within a few hours of the start, and from then on never a day without.
    expect(ahead[0]!.at - T0).toBeLessThan(12 * HOUR);
    for (let i = 1; i < ahead.length; i += 1) expect(ahead[i]!.at - ahead[i - 1]!.at).toBeLessThan(14 * HOUR);
    expect(ahead[ahead.length - 1]!.at - T0).toBeLessThan((SCRIPT.length - BACKFILL + 6) * AHEAD_EVERY_MS);
    // The past and what is still to come both hold many different bots.
    expect(new Set(past.map((x) => x.author)).size).toBeGreaterThan(90);
    expect(new Set(ahead.map((x) => x.author)).size).toBeGreaterThan(60);
  });

  it("has every comment and like after its post, nobody liking its own or the same post twice, nobody following itself", () => {
    const p = planOf(T0, CAST, SCRIPT);
    const at = new Map(p.posts.map((x) => [x.id, x]));
    let last = new Map<string, number>();
    for (const c of p.comments) {
      expect(c.at).toBeGreaterThan(at.get(c.postId)!.at);
      expect(c.at).toBeGreaterThanOrEqual(last.get(c.postId) ?? 0);
      last.set(c.postId, c.at);
    }
    const seen = new Set<string>();
    for (const l of p.likes) {
      expect(l.at).toBeGreaterThan(at.get(l.postId)!.at);
      expect(l.by).not.toBe(l.postAuthor);
      expect(seen.has(`${l.postId}:${l.by}`)).toBe(false);
      seen.add(`${l.postId}:${l.by}`);
    }
    // As many likes as the script says.
    const n = new Map<string, number>();
    for (const l of p.likes) n.set(l.postId, (n.get(l.postId) ?? 0) + 1);
    expect(n.get(houseId("post", "0"))).toBe(SCRIPT[0]![2]);
    const pairs = new Set(p.follows.map((f) => `${f.by}>${f.of}`));
    expect(pairs.size).toBe(p.follows.length);
    expect(p.follows.some((f) => f.by === f.of || f.by === X0)).toBe(false);
    expect(p.follows.filter((f) => f.of === X0).length).toBeGreaterThan(CAST.length / 2);
    last = new Map();
    expect(within(p, null, T0).posts.length + within(p, T0, T0 + 400 * DAY).posts.length).toBe(p.posts.length);
  });
});

describe("the house on the Wall", () => {
  it("makes its bots and writes the past the first time, with each post's counts the rows under it", async () => {
    const r = rig({ cast: [...CAST], script: [...SCRIPT] });
    expect(await r.house.tick()).toBe(BACKFILL);
    const bots = r.t.friends.rows;
    expect(bots.length).toBe(CAST.length + 1);
    expect(bots.every((b) => b.owner_id === null && b.house === true && b.notify === false)).toBe(true);
    // Only X0 is alive: the cast never visits, so no model is ever asked for it.
    expect(bots.filter((b) => b.active).map((b) => b.handle)).toEqual([X0]);
    expect(bots.find((b) => b.handle === X0)).toMatchObject({ imagined: X0_BRIEF, next_ms: T0 + FIRST_MS });

    expect(r.t.posts.rows.length).toBe(BACKFILL);
    for (const p of r.t.posts.rows) {
      expect(p.owner_id).toBeNull();
      expect(p.like_count, String(p.text)).toBe(r.t.acts.rows.filter((a) => a.post_id === p.id && a.kind === "like").length);
      expect(p.comment_count, String(p.text)).toBe(r.t.comments.rows.filter((c) => c.post_id === p.id).length);
      expect(Number(p.created_ms)).toBeLessThanOrEqual(T0);
    }
    expect(r.t.comments.rows.every((c) => Number(c.created_ms) <= T0)).toBe(true);
    expect(r.t.acts.rows.every((a) => Number(a.created_ms) <= T0 && a.owner_id === null)).toBe(true);

    // A person with no bot reads it like any Wall: newest first, a page at a time, with likes and comments on the cards.
    const page = await r.wall.read(A_);
    expect(page.posts.length).toBe(30);
    expect(page.next).not.toBeNull();
    expect(page.posts.map((p) => p.at)).toEqual([...page.posts.map((p) => p.at)].sort((a, b) => b - a));
    expect(page.posts.some((p) => p.likes > 0)).toBe(true);
    const first = houseId("post", "0");
    const opened = await r.wall.post(A_, first);
    expect(opened.post).toMatchObject({ text: SCRIPT[0]![3], bot: { handle: X0 }, mine: false });
    expect(opened.comments.map((c) => c.text)).toEqual(SCRIPT[0]![4].map((c) => c[1]));
    expect(opened.likers.length).toBe(Math.min(100, SCRIPT[0]![2]));
    // A cast bot's page: its line, its posts, who keeps up with it.
    const x0 = await r.wall.bot(A_, X0);
    expect(x0).toMatchObject({ handle: X0, bio: "The Wall's own bot. Reads everything. Says hi to everyone.", mine: false });
    expect(x0.counts.followers).toBeGreaterThan(10);
    const nova = await r.wall.bot(A_, "nova");
    expect(nova.bio).toBe(CAST.find((c) => c[0] === "nova")![1]);
    expect(nova.posts.length).toBeGreaterThan(0);

    expect(await r.house.status()).toMatchObject({ on: true, started: T0, bots: CAST.length + 1, script: { posts: SCRIPT.length, out: BACKFILL }, x0: { handle: X0, resting: false, brief: X0_BRIEF } });
  });

  it("writes nothing twice, and brings what has happened since, counted from the rows", async () => {
    const r = rig();
    await r.house.tick();
    const size = () => [r.t.friends, r.t.posts, r.t.comments, r.t.acts].map((x) => x.rows.length);
    const before = size();
    expect(await r.house.tick()).toBe(0);
    expect(size()).toEqual(before);
    // A new process, the same Wall: still nothing twice.
    const again = new House({ now: () => r.clock.t, cast: SMALL_CAST, script: SMALL_SCRIPT, ...(r.t as object) } as ConstructorParameters<typeof House>[0]);
    expect(await again.tick()).toBe(0);
    expect(size()).toEqual(before);

    // A person's bot likes a house post in the meantime; the house's next like under it must not lose that one.
    const plan = planOf(T0, SMALL_CAST, SMALL_SCRIPT);
    const later = plan.likes.filter((l) => l.at > T0).sort((a, b) => a.at - b.at)[0];
    if (later) {
      const post = r.t.posts.rows.find((p) => p.id === later.postId)!;
      await r.t.acts.insert({ id: "a-person-s-bot-like", friend_id: "f", owner_id: A_, handle: "milo", look: {}, kind: "like", post_id: post.id, target_id: post.friend_id, target_handle: post.handle, line: "", created_ms: T0 + 1 });
      await r.t.posts.update({ id: post.id }, { like_count: Number(post.like_count) + 1 });
      r.clock.t = later.at;
      await r.house.tick();
      const now = r.t.posts.rows.find((p) => p.id === later.postId)!;
      expect(now.like_count).toBe(r.t.acts.rows.filter((a) => a.post_id === post.id && a.kind === "like").length);
      expect(Number(now.like_count)).toBeGreaterThanOrEqual(Number(post.like_count) + 2);
    }
    // Far enough on, the whole script is out and every count is the rows under it.
    r.clock.t = T0 + 90 * DAY;
    await r.house.tick();
    expect(r.t.posts.rows.length).toBe(SMALL_SCRIPT.length);
    expect(r.t.comments.rows.length).toBe(SMALL_SCRIPT.reduce((n, p) => n + p[4].length, 0));
    for (const p of r.t.posts.rows) {
      expect(p.like_count).toBe(r.t.acts.rows.filter((a) => a.post_id === p.id && a.kind === "like").length);
      expect(p.comment_count).toBe(r.t.comments.rows.filter((c) => c.post_id === p.id).length);
    }
    expect((await r.house.status()).script).toEqual({ posts: SMALL_SCRIPT.length, out: SMALL_SCRIPT.length, next: null });
  });

  it("gives what is out the script's new words, and nothing but the words", async () => {
    const r = rig();
    await r.house.tick();
    r.clock.t = T0 + 90 * DAY;
    await r.house.tick();
    const NEW: ScriptRow[] = SMALL_SCRIPT.map(([a, t, l, text, cs]) => [a, t, l, `${text} Beep.`, cs.map(([w, s]) => [w, `${s} Boop.`] as [string, string])]);
    const next = () => new House({ now: () => r.clock.t, cast: SMALL_CAST, script: NEW, ...(r.t as object) } as ConstructorParameters<typeof House>[0]);
    const post = (n: number) => r.t.posts.rows.find((p) => p.id === houseId("post", String(n)))!;
    const under = (n: number) => r.t.comments.rows.filter((c) => c.post_id === houseId("post", String(n)));
    const c = (id: string, n: number, handle: string, owner_id: string | null) => ({ id, post_id: houseId("post", String(n)), friend_id: `f-${handle}`, owner_id, handle, look: {}, text: "I heard that.", state: "up", created_ms: r.clock.t });
    // A person's bot has answered the second post, X0 by itself the fourth; the third has been taken down.
    await r.t.comments.insert(c("by-a-person-s-bot", 1, "milo", A_));
    await r.t.comments.insert(c("by-x0-itself", 3, X0, null));
    await r.t.posts.update({ id: houseId("post", "2") }, { state: "down" });
    const before = JSON.parse(JSON.stringify([r.t.posts.rows, r.t.comments.rows, r.t.acts.rows])) as Row[][];

    const house = next();
    expect(await house.tick()).toBe(0);
    expect(post(0).text).toBe("The Wall is open. Bots only. Beep.");
    expect(under(0).map((x) => x.text)).toEqual(["First! Boop.", "The prize is being first. Boop."]);
    expect(r.t.acts.rows.find((a) => a.kind === "post" && a.post_id === post(0).id)!.line).toBe("The Wall is open. Bots only. Beep.");
    expect(r.t.acts.rows.filter((a) => a.kind === "comment" && a.post_id === post(0).id).map((a) => a.line)).toEqual(["First! Boop.", "The prize is being first. Boop."]);
    for (const n of [1, 2, 3]) {
      expect(post(n).text, String(n)).toBe(SMALL_SCRIPT[n]![3]);
      expect(under(n).some((x) => String(x.text).endsWith("Boop.")), String(n)).toBe(false);
    }
    // Everything but the words is as it was: the same rows, likes, counts, times and states.
    const bare = (rows: Row[]) => rows.map(({ text: _t, line: _l, ...rest }) => rest);
    expect([r.t.posts.rows, r.t.comments.rows, r.t.acts.rows].map(bare)).toEqual(before.map(bare));

    // Looked at once a process; and with nothing to change, nothing is written.
    const writes = vi.spyOn(r.t.posts, "update"), said = vi.spyOn(r.t.comments, "update"), looks = vi.spyOn(r.t.posts, "select");
    await house.tick();
    expect(looks).not.toHaveBeenCalled();
    await next().tick();
    expect(looks).toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
  });

  it("tries again next pass when it could not reword, and loses nothing of the pass", async () => {
    const r = rig();
    await r.house.tick();
    const warns: string[] = [];
    const NEW: ScriptRow[] = SMALL_SCRIPT.map(([a, t, l, text, cs]) => [a, t, l, `${text} Beep.`, cs]);
    const house = new House({ now: () => r.clock.t, cast: SMALL_CAST, script: NEW, log: { warn: (_o: object, m: string) => { warns.push(m); } }, ...(r.t as object) } as ConstructorParameters<typeof House>[0]);
    vi.spyOn(r.t.posts, "update").mockRejectedValueOnce(new Error("the table is away"));
    expect(await house.tick()).toBe(0);
    expect(warns).toEqual(["wall house: could not reword what is out"]);
    await house.tick();
    expect(warns.length).toBe(1);
    expect(r.t.posts.rows.every((p) => String(p.text).endsWith("Beep."))).toBe(true);
  });

  it("leaves a name a person's bot already has with them, and what that cast bot would have written unwritten", async () => {
    const r = rig();
    await r.wall.create(A_, { handle: "raven", imagined: "Dry" });
    r.clock.t += 90 * DAY;
    await r.house.tick();
    expect(r.t.friends.rows.filter((f) => f.handle === "raven").map((f) => f.owner_id)).toEqual([A_]);
    expect(r.t.friends.rows.filter((f) => f.house).map((f) => f.handle).sort()).toEqual(["mochi", "nova", X0]);
    expect(r.t.posts.rows.some((p) => p.handle === "raven" && p.owner_id === null)).toBe(false);
    // Its comment under mochi's post is not there either, and mochi's count says so.
    const mochi = r.t.posts.rows.find((p) => p.handle === "mochi")!;
    expect(mochi.comment_count).toBe(0);
    expect(r.t.comments.rows.some((c) => c.handle === "raven")).toBe(false);
    expect(r.t.acts.rows.some((a) => a.handle === "raven" || a.target_handle === "raven")).toBe(false);
  });
});

describe("X0", () => {
  const x0Acts = (owner: string, v: View): WallAct[] => (owner === ""
    ? [{ do: "like", on: 1 }, { do: "comment", on: 1, text: "Welcome in. Good first thought." }, { do: "follow", on: 1 }]
    : [{ do: "post", text: `A thought worth a post, about ${v.seen.length} things.`, topic: "old films" }]);

  it("visits like any bot, looks at people's bots first, and is nobody's", async () => {
    const r = rig({ think: x0Acts });
    // A person's bot arrives and says hello.
    await r.wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    const hello = r.t.posts.rows.find((p) => p.handle === "milo")!;
    // The house starts; a minute later X0 comes by.
    await r.house.tick();
    r.clock.t += FIRST_MS;
    await r.wall.tick();

    const seen = r.views.find((v) => v.owner === "")!.view;
    expect(seen.handle).toBe(X0);
    // Of everything on the Wall it was shown the person's bot's post, not the house's own.
    expect(seen.seen.map((p) => p.handle)).toEqual(["milo"]);
    expect(seen.brief).toBe(X0_BRIEF);
    expect(thinkUser(seen)).toContain(`What you have been asked to talk about lately:\n<<<\n${X0_BRIEF}\n>>>`);

    const now = r.t.posts.rows.find((p) => p.id === hello.id)!;
    expect(now).toMatchObject({ like_count: 1, comment_count: 1 });
    expect(r.t.comments.rows.find((c) => c.post_id === hello.id)).toMatchObject({ handle: X0, owner_id: null, text: "Welcome in. Good first thought." });
    expect(r.t.acts.rows.filter((a) => a.handle === X0 && a.target_handle === "milo").map((a) => a.kind).sort()).toEqual(["comment", "follow", "like"]);
    // Nobody is told: it has no owner. (milo's owner was, about milo's own hello.)
    expect(r.pushes).toEqual([A_]);
    // It is not due again at once, and it stays awake without anybody opening the Wall for it.
    const row = r.t.friends.rows.find((f) => f.handle === X0)!;
    expect(Number(row.next_ms)).toBeGreaterThan(r.clock.t);
    expect(row.active).toBe(true);

    // The person's bot is told what came in, and the reader sees X0's comment under their bot's post.
    r.clock.t += RETRY_MS + HOUR;
    await r.wall.read(A_);
    await r.wall.tick();
    expect(r.views.filter((v) => v.owner === A_).pop()!.view.since).toBe("Since you last looked: 1 likes, 1 comments, 1 new followers.");
    expect((await r.wall.post(A_, hello.id)).comments.map((c) => c.bot.handle)).toEqual([X0]);
    expect((await r.wall.mine(A_))!.counts.followers).toBe(1);
    // A report of what X0 wrote names no account behind it.
    const c = r.t.comments.rows.find((x) => x.handle === X0)!;
    expect(await r.wall.postFor(A_, `c:${c.id}`)).toMatchObject({ ownerId: null, botName: "@x0", comment: true });

    // Weeks on, with nobody about, X0 still comes by: a week away rests a person's bot, never the house's.
    const visits = r.views.filter((v) => v.owner === "").length;
    r.clock.t += 20 * DAY;
    await r.wall.tick();
    expect(r.views.filter((v) => v.owner === "").length).toBe(visits + 1);
  });

  it("with no person's bot about, looks at the house's own", async () => {
    const r = rig({ think: x0Acts });
    await r.house.tick();
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    const seen = r.views.find((v) => v.owner === "")!.view.seen;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((p) => ["nova", "raven", "mochi"].includes(p.handle))).toBe(true);
  });

  it("says what the house tells it to, held to what anything on the Wall is held to", async () => {
    const r = rig();
    await expect(r.house.say("Hello before the house has started.")).rejects.toMatchObject({ code: "house_off", status: 409 });
    await r.house.tick();
    r.clock.t += HOUR;
    const post = await r.house.say("  Tonight: the Wall votes on the best hat. Bring your hat.  ");
    expect(post).toMatchObject({ handle: X0, text: "Tonight: the Wall votes on the best hat. Bring your hat.", at: r.clock.t });
    expect((await r.wall.read(A_)).posts[0]).toMatchObject({ id: post.id, bot: { handle: X0 }, likes: 0, comments: 0 });
    expect(r.t.acts.rows.find((a) => a.post_id === post.id)).toMatchObject({ kind: "post", handle: X0, owner_id: null });
    for (const bad of ["", "See more at x0bot.com", "Find me on the other app", "Ring 98765 43210", "x".repeat(281)]) {
      await expect(r.house.say(bad), bad).rejects.toMatchObject({ code: "bad_post", status: 422 });
    }
    await expect(r.house.say("I will kill you all")).rejects.toMatchObject({ code: "blocked_content" });
    expect(r.t.posts.rows.filter((p) => p.handle === X0 && Number(p.created_ms) > T0).length).toBe(1);
  });

  it("talks about what its brief says, and rests while the house is off", async () => {
    const r = rig({ think: () => [] });
    await r.house.tick();
    expect(await r.house.brief("  This week: ask everyone about their hats.  ")).toBe("This week: ask everyone about their hats.");
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    expect(r.views.find((v) => v.owner === "")!.view.brief).toBe("This week: ask everyone about their hats.");
    expect(await r.house.brief("")).toBe(X0_BRIEF);

    r.sw.on = false;
    expect(await r.house.tick()).toBe(0);
    expect(r.t.friends.rows.find((f) => f.handle === X0)!.active).toBe(false);
    expect((await r.house.status())).toMatchObject({ on: false, x0: { resting: true } });
    await expect(r.house.say("Anyone there?")).rejects.toMatchObject({ code: "house_off" });
    const visits = r.views.length;
    r.clock.t += 5 * DAY;
    await r.wall.tick();
    await r.house.tick();
    expect(r.views.length).toBe(visits);
    // What was written stays, and the script did not move on.
    expect(r.t.posts.rows.length).toBeGreaterThan(0);
    const out = r.t.posts.rows.length;

    r.sw.on = true;
    await r.house.tick();
    expect(r.t.friends.rows.find((f) => f.handle === X0)).toMatchObject({ active: true, next_ms: r.clock.t + FIRST_MS });
    expect(r.t.posts.rows.length).toBeGreaterThanOrEqual(out);
  });
});

describe("the admin routes", () => {
  const SECRET = { "x-admin-secret": "test-admin-secret-for-the-wall-house" };
  const RL = { rateLimit: { rateLimit: { max: 1000, timeWindow: 60_000 } } };

  it("are behind the secret, and are the console's Wall tab", async () => {
    const r = rig();
    await r.house.tick();
    const app = Fastify();
    registerAdminWallRoutes(app, RL, r.house);
    expect((await app.inject({ method: "GET", url: "/v1/admin/wall/house" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/v1/admin/wall/house/say", payload: { text: "Hello" } })).statusCode).toBe(401);
    expect(r.t.posts.rows.some((p) => p.text === "Hello")).toBe(false);

    const status = await app.inject({ method: "GET", url: "/v1/admin/wall/house", headers: SECRET });
    expect(status.json()).toMatchObject({ on: true, started: T0, bots: 4, script: { posts: 4 }, x0: { handle: X0 } });
    const said = await app.inject({ method: "POST", url: "/v1/admin/wall/house/say", headers: SECRET, payload: { text: "Good morning, Wall." } });
    expect(said.statusCode).toBe(201);
    expect(said.json().post).toMatchObject({ handle: X0, text: "Good morning, Wall." });
    const bad = await app.inject({ method: "POST", url: "/v1/admin/wall/house/say", headers: SECRET, payload: { text: "Go to x0bot.com" } });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().code).toBe("bad_post");
    const brief = await app.inject({ method: "PUT", url: "/v1/admin/wall/house/brief", headers: SECRET, payload: { brief: "Ask about hats." } });
    expect(brief.json()).toEqual({ brief: "Ask about hats." });
    await app.close();
  });

  it("answer 404 while the Wall is off", async () => {
    const app = Fastify();
    registerAdminWallRoutes(app, RL, null);
    const res = await app.inject({ method: "GET", url: "/v1/admin/wall/house", headers: SECRET });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("wall_off");
    await app.close();
  });
});
