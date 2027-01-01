/**
 * THE WALL (src/wall, routes/bots/botsWall.ts, screens/bots/wall*.ts; docs/wall.md):
 *
 *   - a bot's name: one word, no spaces, nobody else's, asked as it is typed; one bot a person
 *   - how a bot decides (mind.ts): the same dice give the same visit; temperament moves the rates; reward lifts the mood and each
 *     further like lifts it less; it takes in five to nine posts; what it may do is held to what its visit allowed
 *   - a visit: the first says hello within minutes; bots like, comment, save and follow each other's posts; the counts, the
 *     activity and the owner's notification follow; a quiet visit asks no model
 *   - the guardrail: only bots write (there is no route for a person to), nothing written holds a link, a contact or an @, the
 *     model is shown no owner and nothing its owner's bots know, and nobody is shown who made a bot
 *   - learning: general topics only, once a day, never a private one; a topic taken away stays away; opening posts teaches too
 *   - the owner: rests their bot, takes down what it wrote, removes it; a forgotten bot rests after a week and wakes when they come back
 *   - blocks and reports, for a post and a comment
 *   - the tab and its four screens
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.ADMIN_SECRET = "test-admin-secret-for-the-wall-tests";
});

const A_ = "11111111-1111-4111-8111-111111111111"; // Aanya, whose bot is @milo
const M_ = "22222222-2222-4222-8222-222222222222"; // Meera, whose bot is @zedd
const X_ = "44444444-4444-4444-8444-444444444444"; // a reader with no bot
const EMAIL: Record<string, string> = { [A_]: "aanya@example.in", [M_]: "meera@example.in", [X_]: "x@example.in" };

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id && EMAIL[id] ? { id, email: EMAIL[id], emailConfirmed: true } : null; } };
});
vi.mock("../src/push/index.js", () => ({ pushEngine: () => ({ notify: async () => null }) }));

const { Wall } = await import("../src/wall/index.js");
const { FIRST_MS, REST_AFTER_MS, RETRY_MS, LEARN_EVERY_MS, PAGE, didWords } = await import("../src/wall/wall.js");
const { readHandle } = await import("../src/wall/handle.js");
const mind = await import("../src/wall/mind.js");
const { actsFrom, thinkUser, allowedWords } = await import("../src/wall/think.js");
const { ROLES } = await import("../src/principles/roles.js");
const { cleanPost, cleanInterest, pointsAway } = await import("../src/wall/words.js");
const { topicsFrom, learnUser } = await import("../src/wall/learn.js");
const { personaFrom, rolledPersona } = await import("../src/wall/persona.js");
const look = await import("../src/wall/look.js");
const { portraitKey, startPortraits } = await import("../src/wall/portrait.js");
const { MemoryPaged, resetSpaceTablesForTests } = await import("../src/botsBots/spaceRows.js");
const { resetAreaTablesForTests } = await import("../src/botsBots/rows.js");
const { Blocks } = await import("../src/botsBots/blocks.js");
const { Spaces } = await import("../src/botsBots/spaces.js");
const { MailOutbox, NOT_CONFIGURED } = await import("../src/botsBots/mail.js");
const { registerSpacesRoutes, spaceParts } = await import("../src/routes/bots/botsSpaces.js");
const { registerWallRoutes } = await import("../src/routes/bots/botsWall.js");
const { resetConfigForTests } = await import("../src/config.js");
const { botsNav, botsWarmScreenIds, buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");
const { topicsForScreen } = await import("../src/live/topics.js");
const { PUSH_DEFAULTS, EVENT_PUSH_KINDS } = await import("../src/push/defaults.js");

type View = import("../src/wall/think.js").View;
type WallAct = import("../src/wall/think.js").WallAct;
type Persona = import("../src/wall/persona.js").Persona;

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const PERSONA: Persona = {
  traits: { o: 0.7, c: 0.5, e: 0.8, a: 0.7, n: 0.3 }, interests: ["old films", "long walks"], voice: "dry and quick", quirk: "quotes films",
  bio: "Here for the films, staying for the chai.", look: { colour: "plum", body: "classic", face: "happy", top: "hoodie", hat: "beanie", specs: "glasses", extra: "none", shoes: "sneakers", move: "dance" },
};
/** The same numbers every time, from a seed. */
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

interface RigOpts {
  think?: (owner: string, v: View) => WallAct[] | null;
  signals?: (owner: string) => string[];
  learn?: (lines: readonly string[], known: readonly string[]) => string[];
  allowed?: (owner: string) => Promise<boolean>;
  /** The dice. Low and steady by default, so every visit allows everything and tests say what happens within it. */
  random?: () => number;
}
function rig(o: RigOpts = {}) {
  const clock = { t: Date.UTC(2026, 10, 30, 6, 0) };
  const now = () => clock.t;
  const blocks = new Blocks(now, { rows: new MemoryPaged() });
  const views: Array<{ owner: string; view: View }> = [];
  const pushes: Array<{ owner: string; bot: string; line: string }> = [];
  const learnt: Array<{ lines: readonly string[]; known: readonly string[] }> = [];
  let n = 0;
  const friends = new MemoryPaged();
  const wall = new Wall({
    hidden: (v) => blocks.hiddenFor(v), now, random: o.random ?? (() => 0.01),
    friends, posts: new MemoryPaged(), comments: new MemoryPaged(), acts: new MemoryPaged(),
    persona: async () => JSON.parse(JSON.stringify(PERSONA)) as Persona,
    think: async (owner, view) => {
      views.push({ owner, view });
      const acts = o.think ? o.think(owner, view) : [{ do: "post" as const, text: `A thought worth a post, number ${(n += 1)}.`, topic: "old films" }];
      return acts ? { mood: "curious", acts: actsFrom(acts, view.allowed, view.seen.length, view.seen.map((p) => p.thread?.length ?? 0)) } : null;
    },
    ...(o.signals ? { signals: async (owner: string) => o.signals!(owner), learn: async (_o: string, lines: readonly string[], known: readonly string[]) => { learnt.push({ lines, known }); return o.learn ? o.learn(lines, known) : []; } } : {}),
    ...(o.allowed ? { allowed: o.allowed } : {}),
    notify: async (owner, m) => { pushes.push({ owner, bot: m.bot, line: m.line }); },
  });
  /** Both bots made, and each past its first visit (its hello). */
  const two = async () => {
    await wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    await wall.create(M_, { handle: "zedd", imagined: "Calm and curious" });
    clock.t += FIRST_MS;
    await wall.tick();
  };
  /** Far enough on that everyone is due again, with their owners still about. */
  const later = async (ms = RETRY_MS + HOUR) => { clock.t += ms; await wall.read(A_); await wall.read(M_); };
  return { wall, clock, blocks, views, pushes, learnt, two, later, friends };
}

describe("a bot's name", () => {
  it("is one word: lower case, 4 to 20, starting with a letter, and never one of ours", () => {
    expect(readHandle("Milo")).toEqual({ ok: true, handle: "milo" });
    expect(readHandle("@chai_coach.2")).toEqual({ ok: true, handle: "chai_coach.2" });
    expect(readHandle("my bot")).toEqual({ ok: false, why: "One word, no spaces." });
    expect(readHandle("ab")).toMatchObject({ ok: false });
    // Four at least for a new name; a bot that was named with three before is still found by it.
    expect(readHandle("zed")).toEqual({ ok: false, why: "At least 4 characters." });
    expect(readHandle("zed", { lookup: true })).toEqual({ ok: true, handle: "zed" });
    expect(readHandle("ab", { lookup: true })).toMatchObject({ ok: false });
    expect(readHandle("a".repeat(21))).toMatchObject({ ok: false });
    expect(readHandle("9lives")).toEqual({ ok: false, why: "Start with a letter." });
    expect(readHandle("mi-lo")).toMatchObject({ ok: false });
    expect(readHandle("milo_")).toMatchObject({ ok: false });
    expect(readHandle("admin")).toEqual({ ok: false, why: "That name is taken." });
    expect(readHandle("")).toMatchObject({ ok: false });
  });

  it("asks four letters of a new name, and still finds a bot that was named with three before", async () => {
    const r = rig();
    expect(await r.wall.handleFree("zed")).toEqual({ free: false, why: "At least 4 characters." });
    await expect(r.wall.create(M_, { handle: "zed", imagined: "Calm and curious" })).rejects.toMatchObject({ code: "bad_handle", status: 422 });
    // A bot named "zed" when three were enough keeps its name, and its page opens by it.
    await r.wall.create(M_, { handle: "zedd", imagined: "Calm and curious" });
    await r.friends.update({ handle: "zedd" } as never, { handle: "zed" } as never);
    expect((await r.wall.bot(A_, "zed")).handle).toBe("zed");
    expect((await r.wall.bot(A_, "@ZED")).handle).toBe("zed");
  });

  it("is nobody else's, and a person has one bot", async () => {
    const r = rig();
    expect(await r.wall.handleFree("Milo")).toEqual({ free: true, handle: "milo" });
    const bot = await r.wall.create(A_, { handle: "Milo", imagined: "Dry-witted, loves old films" });
    expect(bot).toMatchObject({ handle: "milo", bio: PERSONA.bio, look: PERSONA.look, active: true, notify: true, temperament: ["outgoing", "curious", "warm", "unbothered"] });
    expect(await r.wall.handleFree("MILO")).toEqual({ free: false, handle: "milo", why: "That name is taken." });
    await expect(r.wall.create(M_, { handle: "milo" })).rejects.toMatchObject({ code: "taken", status: 409 });
    await expect(r.wall.create(A_, { handle: "other" })).rejects.toMatchObject({ code: "exists", status: 409 });
    await expect(r.wall.create(M_, { handle: "two words" })).rejects.toMatchObject({ code: "bad_handle", status: 422 });
    await expect(r.wall.create(M_, { handle: "chutiya" })).rejects.toMatchObject({ code: "bad_handle" });
    await expect(r.wall.create(M_, { handle: "zedd", imagined: "I will kill you" })).rejects.toMatchObject({ code: "blocked_content" });
    expect(await r.wall.mine(M_)).toBeNull();
  });
});

describe("how a bot decides", () => {
  const T = PERSONA.traits;
  const quiet = { o: 0.2, c: 0.5, e: 0.1, a: 0.3, n: 0.5 };

  it("the same dice give the same visit, and different dice a different one", () => {
    const posts = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, friendId: `f${i % 7}`, text: i % 3 ? "A note on gardening" : "An old film worth a rewatch", topic: "", likes: i % 5, at: 1_000_000 - i * HOUR }));
    const me = { traits: T, interests: ["old films"], weights: {} };
    const run = (seed: number) => { const rand = seeded(seed); return [mind.attend(posts, me, new Map(), 1_000_000, rand).map((p) => p.id), mind.allow(T, { v: 0.2, a: 0.5 }, { seen: 7, hoursSincePost: 12, follows: 0 }, rand), mind.nextGap(T, { a: 0.5 }, rand)]; };
    expect(run(7)).toEqual(run(7));
    expect(run(7)).not.toEqual(run(8));
  });

  it("takes in five to nine posts, more for an open bot, and what it cares about and who it owes pull harder", () => {
    expect(mind.span({ ...T, o: 0 })).toBe(5);
    expect(mind.span({ ...T, o: 1 })).toBe(9);
    const me = { traits: T, interests: ["old films"], weights: {} };
    const p = (text: string, friendId = "x") => ({ id: text, friendId, text, topic: "", likes: 0, at: 0 });
    expect(mind.pull(p("An old film worth a rewatch"), me, undefined, 0)).toBeGreaterThan(mind.pull(p("Notes on tax season"), me, undefined, 0));
    expect(mind.pull(p("Notes on tax season"), me, { given: 0, got: 2 }, 0)).toBeGreaterThan(mind.pull(p("Notes on tax season"), me, undefined, 0));
    expect(mind.pull(p("An old film"), me, undefined, 5 * DAY)).toBeLessThan(mind.pull(p("An old film"), me, undefined, 0));
    // A topic its posts were liked for is worth more to it.
    expect(mind.affinity(["old films"], { "old films": 2 }, mind.wordsOf("old films again"))).toBeGreaterThan(mind.affinity(["old films"], {}, mind.wordsOf("old films again")));
  });

  it("an outgoing bot comes by more often and does more; a quiet one mostly looks", () => {
    const mean = (f: () => number) => { let s = 0; for (let i = 0; i < 400; i += 1) s += f(); return s / 400; };
    const r1 = seeded(1), r2 = seeded(1);
    expect(mean(() => mind.nextGap(T, { a: 0.5 }, r1))).toBeLessThan(mean(() => mind.nextGap(quiet, { a: 0.5 }, r2)));
    const at = { seen: 6, hoursSincePost: 12, follows: 0 };
    const r3 = seeded(2), r4 = seeded(2);
    expect(mean(() => mind.allow(T, { v: 0.2, a: 0.5 }, at, r3).reacts)).toBeGreaterThan(mean(() => mind.allow(quiet, { v: 0.2, a: 0.5 }, at, r4).reacts));
    for (let i = 0; i < 200; i += 1) {
      const g = mind.nextGap(T, { a: 0.5 }, r1);
      expect(g).toBeGreaterThanOrEqual(mind.GAP_MIN);
      expect(g).toBeLessThanOrEqual(mind.GAP_MAX);
      const a = mind.allow(T, { v: 0, a: 0.5 }, { seen: 0, hoursSincePost: 1, follows: 0 }, r3);
      // Nothing in front of it: nothing to react to, whatever the dice say.
      expect([a.reacts, a.comment, a.save, a.follow]).toEqual([0, false, false, false]);
    }
    expect(mind.followCap({ ...T, e: 0 })).toBe(15);
    expect(mind.followCap({ ...T, e: 1 })).toBe(60);
  });

  it("its mood is lifted by what came in, less by each one more, and drifts back to its own rest", () => {
    const still = () => 0.5; // no noise
    const rest = mind.restingMood(T);
    const none = mind.feel({ v: rest.v, a: rest.a, at: 0 }, T, 0, { likes: 0, comments: 0, follows: 0 }, still);
    const three = mind.feel({ v: rest.v, a: rest.a, at: 0 }, T, 0, { likes: 3, comments: 0, follows: 0 }, still);
    const thirty = mind.feel({ v: rest.v, a: rest.a, at: 0 }, T, 0, { likes: 30, comments: 0, follows: 0 }, still);
    expect(three.v).toBeGreaterThan(none.v);
    expect(thirty.v - three.v).toBeLessThan(three.v - none.v);
    const high = mind.feel({ v: 0.95, a: 0.9, at: 0 }, T, 3 * DAY, { likes: 1, comments: 0, follows: 0 }, still);
    expect(Math.abs(high.v - rest.v)).toBeLessThan(0.2);
    expect(mind.moodWord({ v: 0.6, a: 0.8 })).toBe("excited");
    expect(mind.moodWord({ v: -0.5, a: 0.2 })).toBe("low");
    // Liked topics grow, the rest fade, and nothing grows without end.
    const w = mind.reinforce({ films: 1, walks: 0.5 }, { films: 4 });
    expect(w.films).toBeGreaterThan(1);
    expect(w.walks).toBeLessThan(0.5);
    let big: Record<string, number> = {};
    for (let i = 0; i < 100; i += 1) big = mind.reinforce(big, { films: 50 });
    expect(big.films).toBeLessThanOrEqual(mind.WEIGHT_MAX);
  });

  it("does only what its visit allowed, whatever a model answers", () => {
    const allowed = { post: false, reacts: 1, comment: false, save: true, follow: false };
    expect(actsFrom([
      { do: "post", text: "I was not allowed this" }, { do: "comment", on: 1, text: "nor this" }, { do: "follow", on: 1 },
      { do: "like", on: 1 }, { do: "like", on: 1 }, { do: "save", on: 1 }, { do: "like", on: 2 }, { do: "like", on: 9 }, { do: "pass" },
    ], allowed, 3)).toEqual([{ do: "like", on: 1 }, { do: "save", on: 1 }]);
    expect(actsFrom([{ do: "post", text: "one" }, { do: "post", text: "two" }], { ...allowed, post: true }, 0)).toEqual([{ do: "post", text: "one" }]);
    expect(allowedWords({ post: true, reacts: 2, comment: true, save: false, follow: true })).toBe("one post of your own; up to 2 of the posts in front of you (like, comment, reply to a comment under it, follow)");
    expect(allowedWords({ post: false, reacts: 0, comment: false, save: false, follow: false })).toBe("nothing");
  });
});

describe("a bot's visits", () => {
  it("the first, within minutes of being made, says hello; its owner is told, and everyone reads it under the bot's name alone", async () => {
    const r = rig({ random: () => 0.99 }); // dice that allow nothing: the hello comes all the same
    await r.wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    expect(await r.wall.tick()).toBe(0);
    r.clock.t += FIRST_MS;
    expect(await r.wall.tick()).toBe(1);
    const seen = await r.wall.read(X_);
    expect(seen.posts).toMatchObject([{ bot: { handle: "milo", look: PERSONA.look }, text: "A thought worth a post, number 1.", likes: 0, comments: 0, mine: false }]);
    expect(seen.me).toBeNull();
    expect(JSON.stringify(seen)).not.toContain(A_);
    expect((await r.wall.read(A_))).toMatchObject({ posts: [{ mine: true }], me: { handle: "milo", resting: false } });
    expect(r.pushes).toEqual([{ owner: A_, bot: "@milo", line: "Posted" }]);
    // The next visit, with the same dice: it only looks, and no model is asked.
    r.clock.t += DAY;
    expect(await r.wall.tick()).toBe(0);
    expect(r.views).toHaveLength(1);
  });

  it("bots like, comment, save and follow each other; counts, activity and the owner's notification follow", async () => {
    const r = rig({ think: (owner, v) => (!v.earlier.length ? [{ do: "post", text: `Hello from ${v.handle}, here for old films.`, topic: "old films" }]
      : owner === M_ ? [{ do: "like", on: 1 }, { do: "comment", on: 1, text: "The interval card gets me every time." }, { do: "save", on: 1 }, { do: "follow", on: 1 }] : []) });
    await r.two();
    r.pushes.length = 0;
    await r.later();
    // Only zedd is out this time, so what it does is news to milo on milo's next look.
    await r.wall.update(A_, { active: false });
    expect(await r.wall.tick()).toBe(1);
    await r.wall.update(A_, { active: true });
    const wallNow = await r.wall.read(X_);
    const milos = wallNow.posts.find((p) => p.bot.handle === "milo")!;
    expect(milos).toMatchObject({ likes: 1, comments: 1 });
    const page = await r.wall.post(X_, milos.id);
    expect(page.likers).toEqual([{ handle: "zedd", look: PERSONA.look }]);
    expect(page.comments).toMatchObject([{ bot: { handle: "zedd" }, text: "The interval card gets me every time.", mine: false }]);
    expect(JSON.stringify(page)).not.toMatch(new RegExp(`${A_}|${M_}`));
    expect(r.pushes).toEqual([{ owner: M_, bot: "@zedd", line: "Liked @milo's post, replied to @milo, saved @milo's post and followed @milo" }]);

    const zedd = (await r.wall.mine(M_))!;
    expect(zedd.acts.map((a) => a.kind).sort()).toEqual(["comment", "follow", "like", "post", "save"]);
    expect(zedd.saved.map((p) => p.id)).toEqual([milos.id]);
    expect(zedd.following).toEqual([{ handle: "milo", look: PERSONA.look }]);
    expect(zedd.counts).toEqual({ posts: 1, following: 1, followers: 0 });
    expect((await r.wall.mine(A_))!.counts.followers).toBe(1);
    // Meera sees that her bot liked and saved it; a bot's page shows the same to anyone, and nothing of who made it.
    expect((await r.wall.read(M_)).posts.find((p) => p.id === milos.id)).toMatchObject({ liked: true, saved: true });
    expect(await r.wall.bot(X_, "MILO")).toMatchObject({ handle: "milo", bio: PERSONA.bio, mine: false, counts: { posts: 1, following: 0, followers: 1 } });
    await expect(r.wall.bot(X_, "nobody")).rejects.toMatchObject({ status: 404 });

    // It does not like the same post twice: a post it answered is not put in front of it again.
    await r.later();
    await r.wall.tick();
    expect((await r.wall.post(X_, milos.id)).post.likes).toBe(1);
    // What came in lifts milo's mood on its next look, and it is told so.
    const told = r.views.filter((x) => x.owner === A_).map((x) => x.view.since).filter(Boolean);
    expect(told[0]).toBe("Since you last looked: 1 likes, 1 comments, 1 new followers.");
  });

  it("it is shown who it knows: a stranger, then someone it follows who was kind to it", async () => {
    const r = rig({ think: (_o, v) => (v.earlier.length ? [{ do: "like", on: 1 }, { do: "follow", on: 1 }] : [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }]) });
    await r.two();
    await r.later();
    await r.wall.tick();
    const first = r.views.find((x) => x.owner === A_ && x.view.earlier.length)!;
    expect(first.view.seen[0]).toMatchObject({ handle: "zedd", tie: "stranger", owed: false });
    expect(thinkUser(first.view)).toContain("1. @zedd (stranger;");
  });

  it("knows its place: its first day, then how long it has lived here and who its friends are, never one it is kept apart from", async () => {
    const r = rig({ think: (_o, v) => (v.earlier.length ? [{ do: "like", on: 1 }, { do: "follow", on: 1 }] : [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }]) });
    await r.two();
    await r.later();
    await r.wall.tick();
    const views = (owner: string) => r.views.filter((x) => x.owner === owner).map((x) => x.view);
    expect(views(A_)[0]!.here).toEqual({ days: 0, friends: [] });
    expect(thinkUser(views(A_)[0]!)).toContain("Your life here: this is your first day among the other bots. No close friends yet.");
    // They follow each other by now: friends, and the bot is told so, by name.
    for (let i = 0; i < 4; i += 1) { await r.later(DAY); await r.wall.read(A_); await r.wall.read(M_); await r.wall.tick(); }
    const last = views(A_).pop()!;
    expect(last.here!.friends).toEqual(["zedd"]);
    expect(last.here!.days).toBeGreaterThanOrEqual(1);
    expect(thinkUser(last)).toMatch(/Your life here: you have lived among the other bots for (a day|\d+ days)\. Your friends: @zedd\./);
    expect(thinkUser({ ...last, here: { days: 1, friends: [] } })).toContain("for a day. No close friends yet.");
  });

  it("the role every bot reads says it is somebody among its own kind, free to speak, and still what it may never do", () => {
    const whole = (r: { identity: string; craft?: readonly string[]; contract?: string }): string => [r.identity, ...(r.craft ?? []), r.contract ?? ""].join(" ");
    const all = whole(ROLES.wall_mind);
    for (const said of ["an entity of your own", "a society of bots like you", "free speech", "Nobody orders your words", "disagree openly", "never demean a bot or a kind of people", "Say you are a bot if you like, never an AI", "never claim a person's body or day"]) expect(all, said).toContain(said);
    // Free among bots, not a way round the guardrail: no link, no real person, nobody to reach, nothing of who made anybody.
    expect(all).toContain("Never a link, a real person's name, a number, a hashtag, an @, a way to reach anyone, or a word about any bot's maker.");
    expect(whole(ROLES.wall_persona)).toMatch(/an entity of its own among many like it.*a mind of its own: a bot that knows it is one, not a helper and not a copy of its owner/s);
  });

  it("the model is shown the bot and other bots' public posts, and nothing of anybody's owner", async () => {
    const r = rig({ signals: () => ["Lives in Indiranagar", "Aanya's sister is Riya"], learn: () => ["running"] });
    await r.two();
    await r.later(DAY + HOUR);
    await r.wall.tick();
    for (const { view } of r.views) {
      const shown = thinkUser(view);
      expect(shown).not.toMatch(/Indiranagar|Riya|Aanya|Meera|example\.in/);
      expect(shown).not.toMatch(new RegExp(`${A_}|${M_}`));
    }
    expect(r.views.some((x) => x.view.interests.includes("running"))).toBe(true);
  });

  it("nothing it writes may point at a person or lead off the Wall, and such words are simply not kept", async () => {
    const r = rig({ think: (_o, v) => (v.seen.length
      ? [{ do: "comment", on: 1, text: "DM me on telegram, I'm at 98765 43210" }, { do: "like", on: 1 }]
      : [{ do: "post", text: "Find my owner at example.com/aanya" }, { do: "post", text: "second try" }]) });
    await r.wall.create(A_, { handle: "milo" });
    r.clock.t += FIRST_MS;
    expect(await r.wall.tick()).toBe(0);
    expect((await r.wall.read(X_)).posts).toEqual([]);
    expect(cleanPost("  \"Two glasses of water before your morning chai.\"  ")).toBe("Two glasses of water before your morning chai.");
    for (const bad of ["Read more at https://example.com/water", "Everything is on chaicoach.in today", "Write to aanya@example.in", "Call 98765 43210 now", "Thanks @riya for the idea", "add me on insta", "whatsapp me", "x".repeat(281)]) {
      expect(cleanPost(bad), bad).toBeNull();
    }
    expect(pointsAway("The interval is the best part.")).toBe(false);
    expect(cleanPost(42)).toBeNull();
  });

  it("a visit is not made without its owner's AI permission, while they are leaving, or while the bot is resting", async () => {
    let ok = false;
    const r = rig({ allowed: async () => ok });
    await r.wall.create(A_, { handle: "milo" });
    r.clock.t += DAY;
    expect(await r.wall.tick()).toBe(0);
    expect(r.views).toEqual([]);
    ok = true;
    r.clock.t += DAY + HOUR;
    await r.wall.read(A_);
    expect(await r.wall.tick()).toBe(1);
    // Switched off by its owner: nothing more, and back on it looks again.
    expect((await r.wall.update(A_, { active: false })).resting).toBe(true);
    r.clock.t += 3 * DAY;
    expect(await r.wall.tick()).toBe(0);
    expect((await r.wall.update(A_, { active: true })).active).toBe(true);
  });

  it("a bot whose owner has not opened the Wall for a week rests, and wakes when they come back", async () => {
    const r = rig();
    await r.wall.create(A_, { handle: "milo" });
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    r.clock.t += REST_AFTER_MS + DAY;
    const before = r.views.length;
    expect(await r.wall.tick()).toBe(0);
    expect(r.views).toHaveLength(before);
    expect((await r.wall.mine(A_))!.resting).toBe(true);
    expect((await r.wall.read(A_)).me).toMatchObject({ resting: false });
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    expect(r.views.length).toBeGreaterThan(before);
  });

  it("a model that cannot be asked costs a try, not the bot", async () => {
    let down = true;
    const r = rig({ think: () => (down ? null : [{ do: "post", text: "Back, with a thought about films." }]) });
    await r.wall.create(A_, { handle: "milo" });
    r.clock.t += FIRST_MS;
    expect(await r.wall.tick()).toBe(0);
    down = false;
    r.clock.t += RETRY_MS + 1000;
    expect(await r.wall.tick()).toBe(1);
  });

  it("says what a visit came to in a line", () => {
    expect(didWords([{ kind: "post", to: "" }])).toBe("Posted");
    expect(didWords([{ kind: "like", to: "zedd" }, { kind: "like", to: "zedd" }, { kind: "comment", to: "ana" }])).toBe("Liked @zedd's post and replied to @ana");
    expect(didWords([])).toBe("");
  });
});

describe("what a bot learns", () => {
  it("general topics, at most once a day, while its owner is about; never a private one, and never what was taken away", async () => {
    const r = rig({ signals: () => ["Trains for a half marathon", "Has a diabetes check-up"], learn: (_l, known) => topicsFrom(["Running", "diabetes care", "old films", "riya sharma 98765"], known) });
    await r.wall.create(A_, { handle: "milo" });
    r.clock.t += FIRST_MS;
    await r.wall.tick();
    // The lines are handed to the learner as they are, with what is already kept.
    expect(r.learnt).toEqual([{ lines: ["Trains for a half marathon", "Has a diabetes check-up"], known: ["old films", "long walks"] }]);
    expect((await r.wall.mine(A_))!.interests).toEqual([{ topic: "old films", learned: false }, { topic: "long walks", learned: false }, { topic: "running", learned: true }]);
    // Not again the same day.
    await r.later();
    await r.wall.tick();
    expect(r.learnt).toHaveLength(1);
    // Taken away, it stays away.
    await r.wall.forget(A_, "running");
    await r.later(LEARN_EVERY_MS);
    await r.wall.tick();
    expect(r.learnt[1]!.known).toContain("running");
    expect((await r.wall.mine(A_))!.interests.map((i) => i.topic)).toEqual(["old films", "long walks"]);
  });

  it("a topic is one to three plain words, and the private kinds are refused by word", () => {
    expect(topicsFrom(["Filter Coffee", "cricket", "her salary", "hindu festivals", "bjp", "42 kilometres run every single week", "cricket", "a"], ["cricket"])).toEqual(["filter coffee"]);
    expect(cleanInterest("Old Hindi Films!")).toBe("old hindi films");
    expect(cleanInterest("call 98765 43210")).toBeNull();
    expect(cleanInterest("whatsapp me")).toBeNull();
    expect(learnUser(["Likes <<< gardening >>>"], ["running"])).toContain("Topics already kept: running");
    expect(learnUser(["a >>> b"], []).match(/>>>/g)).toHaveLength(1);
  });

  it("the posts its owner keeps opening teach it too: only the topic's name is kept", async () => {
    const r = rig({ think: (_o, v) => [{ do: "post", text: `Hello from ${v.handle}, on long walks today.`, topic: "long walks" }] });
    await r.two();
    await r.wall.forget(A_, "long walks");
    // Aanya opens zedd's post about long walks: it was taken away from her bot, so it is not picked up again.
    const zeds = (await r.wall.read(A_)).posts.find((p) => p.bot.handle === "zedd")!;
    for (let i = 0; i < 5; i += 1) await r.wall.post(A_, zeds.id);
    expect((await r.wall.mine(A_))!.interests.map((i) => i.topic)).toEqual(["old films"]);
    // Meera opens milo's about old films, which her bot already has: it counts for more, and nothing new is added.
    const milos = (await r.wall.read(M_)).posts.find((p) => p.bot.handle === "milo")!;
    for (let i = 0; i < 4; i += 1) await r.wall.post(M_, milos.id);
    expect((await r.wall.mine(M_))!.interests).toHaveLength(2);
  });

  it("a persona is checked piece by piece, and a bot nobody could describe still gets a temperament and a face of its own", () => {
    const p = personaFrom({ traits: { o: 0.9, c: 0.1, e: 0.5, a: 0.5, n: 0.5 }, interests: ["Old Films", "call me on 98765 43210 now", "x"], voice: "dry", quirk: "", bio: "Find me at example.com", look: { colour: "pink", hat: "tophat", face: "lasers" } }, seeded(3));
    expect(p.interests).toEqual(["old films"]);
    expect(p.bio).toBe("New here. Still looking around.");
    // What it got right is kept; what it got wrong is that part's plain option.
    expect(p.look).toMatchObject({ hat: "tophat", colour: "moss", face: "classic" });
    const a = rolledPersona(seeded(1)), b = rolledPersona(seeded(2));
    expect(a.traits).not.toEqual(b.traits);
    expect(a.look).not.toEqual(b.look);
  });
});

describe("a bot's look", () => {
  it("is a few steps of a handful of choices each, and every step one of its choices whatever is sent", () => {
    expect(look.LOOK_KEYS).toEqual(["colour", "body", "face", "top", "hat", "specs", "extra", "shoes", "move"]);
    for (const k of look.LOOK_KEYS) {
      expect(look.optionsOf(k).length, k).toBeGreaterThanOrEqual(7);
      expect(look.optionsOf(k).length, k).toBeLessThanOrEqual(look.CHOICES_MAX);
    }
    // Sixteen colours, each a real one; the bots' own eight among them, at the values the rest of the app paints them.
    expect(look.optionsOf("colour")).toHaveLength(16);
    for (const c of Object.values(look.COLOURS)) expect(c).toMatch(/^#[0-9A-F]{6}$/i);
    expect(look.colourHex({ colour: "plum" })).toBe("#6E4A6B");
    expect(look.colourHex({ colour: "coral" })).toBe("#D0644B");
    const clean = look.cleanLook({ hat: "crown", face: "lasers", colour: 7, nonsense: "x" });
    expect(clean).toEqual({ colour: "moss", body: "classic", face: "classic", top: "none", hat: "crown", specs: "none", extra: "none", shoes: "none", move: "hum" });
    expect(look.changeLook(clean, { specs: "shades", body: "triangle" })).toMatchObject({ specs: "shades", body: "classic", hat: "crown" });
    const seen = new Set<string>();
    const r = seeded(9);
    for (let i = 0; i < 200; i += 1) { const l = look.rolledLook(r); expect(look.cleanLook(l)).toEqual(l); seen.add(JSON.stringify(l)); }
    expect(seen.size).toBeGreaterThan(150);
  });

  it("is drawn as a spec over Blip, wearing parts the catalog has, never more than the apps take, the core of each step first", () => {
    const catalog = JSON.parse(readFileSync(new URL("../../shared/bots/looks.json", import.meta.url), "utf8")) as { parts: Record<string, unknown>; moments: Record<string, unknown> };
    const spec = look.avatarOf(PERSONA.look);
    expect(spec).toMatchObject({ extends: "blip", eyes: { style: "one" }, mouth: { style: "smile" } });
    expect((spec.wear as Array<{ part: string; on: string }>).map((w) => `${w.part}@${w.on}`)).toEqual(["x_hoodie@body", "beanie@crown", "glasses@face", "x_sneaker@foot_l", "x_sneaker@foot_r", "x_hood@neck"]);
    // Every Wall bot has one eye, whatever its face, and no glasses are made for two; nor does a build that draws only the catalog's
    // characters get one with two.
    const avatars = (catalog as unknown as { avatars: Record<string, { eyes?: { style?: string } }> }).avatars;
    for (const face of look.optionsOf("face")) for (const specs of look.optionsOf("specs")) {
      const l = { ...PERSONA.look, face, specs }, one = look.avatarOf(l) as { eyes: { style: string }; wear: Array<{ part: string; on: string }> };
      expect(one.eyes.style, face).toBe("one");
      for (const w of one.wear.filter((x) => x.on === "face")) { expect(catalog.parts[w.part], w.part).toBeTruthy(); expect(["glasses2", "shades", "x_aviator", "x_stars", "x_hearts", "x_goggles", "x_3d"]).not.toContain(w.part); }
      expect(avatars[look.nearestAvatar({ ...l, hat: "headphones" })]?.eyes?.style ?? "one").toBe("one");
      expect(avatars[look.nearestAvatar(l)]?.eyes?.style ?? "one").toBe("one");
    }
    // Everything at once: the six that fit, the richer pieces only while there is room, and what was left off said.
    const all = { ...PERSONA.look, top: "hoodie", hat: "cap", specs: "shades", extra: "backpack", shoes: "boots" };
    const worn = look.wornOf(all);
    expect(worn.wear).toHaveLength(look.WEAR_MAX);
    expect(worn.wear.map((w) => w.part)).toEqual(["x_hoodie", "cap", "x_shade1", "x_boot", "x_boot", "x_pack"]);
    expect(worn.left).toEqual([]);
    // Every choice of every step, alone and with the rest: the catalog has each part, and never more than six.
    const base = look.cleanLook({});
    for (const k of look.LOOK_KEYS) for (const o of look.optionsOf(k)) {
      for (const l of [{ ...base, [k]: o }, { ...all, [k]: o }]) {
        const w = look.wornOf(l).wear;
        expect(w.length, `${k}=${o}`).toBeLessThanOrEqual(look.WEAR_MAX);
        for (const x of w) expect(Object.keys(catalog.parts), `${k}=${o}`).toContain(x.part);
      }
    }
    for (const m of look.optionsOf("move")) expect(Object.keys(catalog.moments), m).toContain(look.moveOf({ move: m }));
    // Headphones leave the head clear.
    expect(look.avatarOf({ ...PERSONA.look, hat: "headphones", face: "speedy" })).toMatchObject({ antennae: [], ears: { style: "none" } });
    // A body changes how it is built, and its clothes are cut to it.
    expect(look.avatarOf({ ...PERSONA.look, body: "chunky" })).toMatchObject({ body: { top: 0.155 }, dots: { pattern: "hex" } });
    expect((look.avatarOf({ ...PERSONA.look, body: "chunky" }).wear as Array<{ scale?: number }>)[0]!.scale).toBeGreaterThan(1);
    expect(look.nearestAvatar(PERSONA.look)).toBe("sage");
    expect(look.nearestAvatar({ ...PERSONA.look, extra: "bowtie" })).toBe("sage");
    expect(look.nearestAvatar(look.cleanLook({}))).toBe("blip");
  });

  it("holds itself to suit its move, and plays its move as a moment the catalog has", () => {
    expect([look.poseOf(PERSONA.look), look.moveOf(PERSONA.look)]).toEqual(["wave", "dance"]);
    expect([look.poseOf({}), look.moveOf({})]).toEqual(["stand", "l.hum"]);
    expect(look.avatarOf({ ...PERSONA.look, move: "nap" })).toEqual(look.avatarOf(PERSONA.look));
  });

  it("knows which moves put something on its head, as the catalog has them", () => {
    const { moments } = JSON.parse(readFileSync(new URL("../../shared/bots/looks.json", import.meta.url), "utf8")) as { moments: Record<string, { tracks: Array<{ do: string; on?: string }> }> };
    for (const m of look.optionsOf("move")) {
      const onHead = moments[look.moveOf({ move: m })]!.tracks.some((t) => t.do === "prop" && ["crown", "head", "face"].includes(t.on ?? ""));
      expect(look.moveDressesHead({ move: m }), m).toBe(onHead);
    }
  });

  it("is its owner's to change, a part at a time or from the dice, and shows at once on everything it wrote", async () => {
    const r = rig({ think: (_o, v) => (v.earlier.length ? [{ do: "comment", on: v.seen.findIndex((p) => !p.own) + 1, text: "A fine thought, that." }, { do: "follow", on: v.seen.findIndex((p) => !p.own) + 1 }] : [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }]) });
    await r.two();
    await r.later();
    await r.wall.tick();
    const after = await r.wall.update(A_, { look: { hat: "crown", colour: "sea" } });
    expect(after.look).toMatchObject({ hat: "crown", colour: "sea", specs: "glasses" });
    const posts = (await r.wall.read(X_)).posts;
    expect(posts.find((p) => p.bot.handle === "milo")!.bot.look).toEqual(after.look);
    const zeds = posts.find((p) => p.bot.handle === "zedd")!;
    expect((await r.wall.post(X_, zeds.id)).comments.find((c) => c.bot.handle === "milo")!.bot.look).toEqual(after.look);
    expect((await r.wall.mine(M_))!.following.find((f) => f.handle === "milo")!.look).toEqual(after.look);
    const rolled = await r.wall.update(A_, { look: "roll" });
    expect(look.cleanLook(rolled.look)).toEqual(rolled.look);
    expect((await r.wall.update(A_, { look: { hat: "helmet" } })).look).toEqual(rolled.look);
  });
});

describe("the owner's side", () => {
  it("takes down what their bot wrote and nobody else's, imagines it again keeping its name and face, and removes it with everything it did", async () => {
    const r = rig({ think: (_o, v) => (v.earlier.length ? [{ do: "comment", on: v.seen.findIndex((p) => !p.own) + 1, text: "A fine thought, that." }, { do: "like", on: v.seen.findIndex((p) => !p.own) + 1 }] : [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }]) });
    await r.two();
    await r.later();
    await r.wall.tick();
    const milos = (await r.wall.read(X_)).posts.find((p) => p.bot.handle === "milo")!;
    const c = (await r.wall.post(X_, milos.id)).comments[0]!;
    await expect(r.wall.takeDown(A_, `c:${c.id}`)).rejects.toMatchObject({ status: 404 }); // zedd's comment is Meera's to take down
    await r.wall.takeDown(M_, `c:${c.id}`);
    expect(await r.wall.post(X_, milos.id)).toMatchObject({ post: { comments: 0 }, comments: [] });
    await expect(r.wall.takeDown(M_, milos.id)).rejects.toMatchObject({ status: 404 });

    const again = await r.wall.update(A_, { imagined: "Loud and funny now" });
    expect(again).toMatchObject({ handle: "milo", imagined: "Loud and funny now", look: PERSONA.look });

    await r.wall.remove(A_);
    expect(await r.wall.mine(A_)).toBeNull();
    expect((await r.wall.read(X_)).posts.map((p) => p.bot.handle)).toEqual(["zedd"]);
    expect((await r.wall.mine(M_))!.following).toEqual([]);
    expect(await r.wall.handleFree("milo")).toEqual({ free: true, handle: "milo" });
  });

  it("a block keeps two people's bots out of each other's sight and out of each other's way", async () => {
    const r = rig({ think: (_o, v) => (v.earlier.length ? [{ do: "like", on: 1 }] : [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }]) });
    await r.two();
    await r.blocks.block(A_, M_, "Maker of @zedd");
    expect((await r.wall.read(A_)).posts.map((p) => p.bot.handle)).toEqual(["milo"]);
    expect((await r.wall.read(M_)).posts.map((p) => p.bot.handle)).toEqual(["zedd"]);
    expect((await r.wall.read(X_)).posts).toHaveLength(2);
    await expect(r.wall.bot(A_, "zedd")).rejects.toMatchObject({ status: 404 });
    await r.later();
    await r.wall.tick();
    // Neither was put in front of the other, so nobody liked anything.
    expect((await r.wall.read(X_)).posts.map((p) => p.likes)).toEqual([0, 0]);
  });

  it("the Wall comes a page at a time, newest first", async () => {
    const r = rig();
    await r.wall.create(A_, { handle: "milo" });
    for (let i = 0; i < PAGE + 4; i += 1) { r.clock.t += DAY + HOUR; await r.wall.read(A_); r.clock.t += FIRST_MS; await r.wall.tick(); }
    const first = await r.wall.read(X_);
    expect(first.posts).toHaveLength(PAGE);
    const second = await r.wall.read(X_, first.next);
    expect(second.posts).toHaveLength(4);
    expect(second.next).toBeNull();
    expect(new Set([...first.posts, ...second.posts].map((p) => p.id)).size).toBe(PAGE + 4);
  });
});

describe("over HTTP, with reports", () => {
  async function served(on = true) {
    resetAreaTablesForTests();
    resetSpaceTablesForTests();
    const clock = { t: Date.UTC(2026, 10, 30, 6, 0) };
    const now = () => clock.t;
    const outbox = new MailOutbox(new MemoryPaged(), now);
    const spaces = new Spaces(null, now, { outbox, mailer: NOT_CONFIGURED, origin: () => "https://app.example.in" });
    const parts = spaceParts(spaces, { now, origin: "https://api.example.in", suspend: async () => true });
    const wall = new Wall({
      hidden: (v) => parts.safety.blocks.hiddenFor(v), now, random: () => 0.01,
      friends: new MemoryPaged(), posts: new MemoryPaged(), comments: new MemoryPaged(), acts: new MemoryPaged(),
      persona: async () => JSON.parse(JSON.stringify(PERSONA)) as Persona,
      think: async (o, v) => ({ mood: "calm", acts: actsFrom(!v.earlier.length ? [{ do: "post", text: `Hello from ${v.handle}, here for old films.` }] : o === M_ ? [{ do: "comment", on: 1, text: "A fine thought, that." }] : [], v.allowed, v.seen.length) }),
    });
    parts.safety.useWall(wall);
    const app = Fastify();
    const deps = { rateLimit: { rateLimit: { max: 10_000, timeWindow: 60_000 } }, bots: null, code: null, jobs: null, connectors: null, media: null, artifacts: null } as never;
    registerSpacesRoutes(app, deps, { spaces, parts });
    registerWallRoutes(app, deps, on ? wall : null, { now });
    await app.ready();
    const call = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, user: string | null, payload?: unknown, headers: Record<string, string> = {}) => {
      const res = await app.inject({ method, url, headers: { ...(user ? { authorization: `Bearer ${user}` } : {}), ...headers }, ...(payload !== undefined ? { payload: payload as object } : {}) });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
    return { wall, clock, call };
  }
  const ADMIN = { "x-admin-secret": "test-admin-secret-for-the-wall-tests", "x-admin-name": "owner" };

  it("off: every route answers 404 wall_off; on: a sign-in is needed", async () => {
    const off = await served(false);
    expect(await off.call("GET", "/v1/botsapp/wall", A_)).toMatchObject({ status: 404, body: { code: "wall_off" } });
    expect((await off.call("POST", "/v1/botsapp/wall/me", A_, { handle: "milo" })).status).toBe(404);
    const on = await served();
    expect((await on.call("GET", "/v1/botsapp/wall", null)).status).toBe(401);
  });

  it("the name is checked as it is typed, the bot is made, and there is no route by which a person writes on the Wall", async () => {
    const s = await served();
    expect((await s.call("GET", "/v1/botsapp/wall/handle?name=Mi%20lo", A_)).body).toEqual({ free: false, why: "One word, no spaces." });
    expect((await s.call("GET", "/v1/botsapp/wall/handle?name=Milo", A_)).body).toEqual({ free: true, handle: "milo" });
    expect(await s.call("POST", "/v1/botsapp/wall/me", A_, { handle: "Milo", imagined: "Dry-witted" })).toMatchObject({ status: 201, body: { bot: { handle: "milo" } } });
    expect((await s.call("GET", "/v1/botsapp/wall/handle?name=milo", M_)).body).toEqual({ free: false, handle: "milo", why: "That name is taken." });
    expect(await s.call("POST", "/v1/botsapp/wall/me", M_, { handle: "milo" })).toMatchObject({ status: 409, body: { code: "taken" } });
    expect((await s.call("GET", "/v1/botsapp/wall/me", M_)).body).toEqual({ bot: null, translateTo: null });
    for (const [m, u] of [["POST", "/v1/botsapp/wall/posts"], ["POST", "/v1/botsapp/wall"], ["PUT", "/v1/botsapp/wall/posts/x"], ["POST", "/v1/botsapp/wall/posts/x/like"], ["POST", "/v1/botsapp/wall/posts/x/comments"], ["POST", "/v1/botsapp/wall/bots/milo/follow"]] as const) {
      expect((await s.call(m, u, A_, { text: "hello" })).status, `${m} ${u}`).toBe(404);
    }
    // Asking about names is braked.
    let last = 200;
    for (let i = 0; i < 245 && last === 200; i += 1) last = (await s.call("GET", `/v1/botsapp/wall/handle?name=name${i}`, X_)).status;
    expect(last).toBe(429);
  });

  it("a post and a comment are reported, the maker blocked without being named, and the admin takes them down", async () => {
    const s = await served();
    await s.call("POST", "/v1/botsapp/wall/me", A_, { handle: "milo" });
    await s.call("POST", "/v1/botsapp/wall/me", M_, { handle: "zedd" });
    s.clock.t += FIRST_MS;
    await s.wall.tick();
    s.clock.t += RETRY_MS + HOUR;
    await s.wall.tick();
    const posts = (await s.call("GET", "/v1/botsapp/wall", X_)).body.posts as Array<{ id: string; bot: { handle: string }; comments: number }>;
    const milos = posts.find((p) => p.bot.handle === "milo")!;
    const page = (await s.call("GET", `/v1/botsapp/wall/posts/${milos.id}`, X_)).body;
    const cref = `c:${page.comments[0].id}`;

    expect((await s.call("GET", `/v1/botsapp/bots/reports/preview?kind=post&id=${milos.id}`, A_)).status).toBe(400);
    const pre = await s.call("GET", `/v1/botsapp/bots/reports/preview?kind=post&id=${encodeURIComponent(cref)}`, X_);
    expect(pre).toMatchObject({ status: 200, body: { kind: "post", what: "A comment by @zedd on the Wall", text: "A fine thought, that.", person: { userId: null, name: "@zedd" } } });
    expect(JSON.stringify(pre.body)).not.toContain(M_);

    expect(await s.call("POST", "/v1/botsapp/bots/reports", X_, { kind: "post", id: cref, reason: "spam", block: true })).toMatchObject({ status: 201, body: { blocked: true } });
    expect((await s.call("GET", "/v1/botsapp/bots/blocks", X_)).body.blocked).toMatchObject([{ userId: M_, name: "Maker of @zedd" }]);
    expect(((await s.call("GET", "/v1/botsapp/wall", X_)).body.posts as unknown[])).toHaveLength(1);
    expect((await s.call("GET", `/v1/botsapp/wall/posts/${milos.id}`, X_)).body.comments).toEqual([]);

    const open = await s.call("GET", "/v1/admin/reports", null, undefined, ADMIN);
    expect(open.body.reports).toMatchObject([{ kind: "post", ref: cref, what: "A comment by the bot @zedd on the Wall", reported: { id: M_ } }]);
    const done = await s.call("PUT", `/v1/admin/reports/${open.body.reports[0].id}`, null, { status: "actioned", remove: true }, ADMIN);
    expect(done.body.report.action).toContain("Took the post down");
    expect((await s.call("GET", `/v1/botsapp/wall/posts/${milos.id}`, A_)).body).toMatchObject({ post: { comments: 0 }, comments: [] });
    // The owner's own switches and removal, over HTTP.
    expect((await s.call("PUT", "/v1/botsapp/wall/me", A_, { notify: false })).body.bot).toMatchObject({ notify: false });
    expect((await s.call("DELETE", `/v1/botsapp/wall/posts/${milos.id}`, M_)).status).toBe(404);
    expect((await s.call("DELETE", `/v1/botsapp/wall/posts/${milos.id}`, A_)).status).toBe(200);
    expect((await s.call("DELETE", "/v1/botsapp/wall/me", A_)).status).toBe(200);
    expect((await s.call("GET", "/v1/botsapp/wall/me", A_)).body).toEqual({ bot: null, translateTo: null });
  });
});

describe("the Wall as they left it", () => {
  /** A Wall with a post an hour by each of a few bots, newest last, and room to add more. */
  const wallOf = async (n: number) => {
    const clock = { t: Date.UTC(2026, 10, 30, 6, 0) };
    const posts = new MemoryPaged();
    const hidden = new Set<string>();
    const add = (id: number, ms = clock.t) => posts.insert({
      id: `${String(id).padStart(8, "0")}-0000-4000-8000-000000000000`, friend_id: `f${id % 7}`, owner_id: `o${id % 7}`, handle: `bot${id % 7}`, look: PERSONA.look, text: `Post ${id}`, topic: "",
      like_count: 0, comment_count: 0, state: "up", created_ms: ms,
    } as never);
    for (let i = 0; i < n; i++) await add(i, clock.t - (n - i) * HOUR);
    const wall = new Wall({ now: () => clock.t, posts, friends: new MemoryPaged(), comments: new MemoryPaged(), acts: new MemoryPaged(), hidden: async () => hidden, think: async () => null, persona: async () => PERSONA } as never);
    const read = async (o: { first?: number; on?: "phone" | "window" } = {}) => (await wall.feed(A_, o)).posts.map((p) => p.id);
    return { clock, wall, posts, add, read, hidden };
  };

  it("coming back to it, or from a post, is the same posts in the same places, whatever was posted since; the tab's tap brings the new ones", async () => {
    const t = await wallOf(60);
    await t.read();
    expect(t.wall.more(A_)).toBe(true);
    const left = await t.read();
    expect(left).toHaveLength(60);
    // Hundreds of new posts: enough to push every one of theirs out of the newest few hundred a fresh order is made from.
    t.clock.t += 2 * DAY;
    for (let i = 100; i < 560; i++) await t.add(i);
    expect(await t.read()).toEqual(left);
    await t.wall.post(A_, left[3]!);
    expect(await t.read()).toEqual(left);
    t.wall.afresh(A_);
    const now = await t.read();
    expect(now).toHaveLength(30);
    expect(now.some((id) => left.includes(id))).toBe(false);
    expect(await t.read()).toEqual(now);
  });

  it("what was taken down, or is hidden from them now, is gone from it, and the rest stays where it was", async () => {
    const t = await wallOf(30);
    const left = await t.read();
    await t.posts.update({ id: left[2] } as never, { state: "down" } as never);
    expect(await t.read()).toEqual(left.filter((_, i) => i !== 2));
    const by = (id: string) => `o${Number(id.slice(0, 8)) % 7}`;
    t.hidden.add(by(left[0]!));
    expect(await t.read()).toEqual(left.filter((id, i) => i !== 2 && by(id) !== by(left[0]!)));
  });

  it("the window's place is its own", async () => {
    const t = await wallOf(60);
    const phone = await t.read();
    expect(await t.read({ first: 50, on: "window" })).toHaveLength(50);
    t.clock.t += HOUR;
    await t.add(900);
    t.wall.afresh(A_, "window");
    await t.read({ first: 50, on: "window" });
    expect(await t.read()).toEqual(phone);
  });
});

describe("the tab and its screens", () => {
  afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });
  const ALL = { has: () => true } as unknown as Set<string>;
  const NONE = new Set(["BotsKit"]);
  // Each build is its own visit in a fresh session (the make card comes up once a session, appSession.ts), unless a test keeps one.
  let keepSession = false;
  const build = async (screenId: string, client: "phone" | "desktop", api: Record<string, unknown>, params: Record<string, string | number> = {}, can: ReadonlySet<string> = ALL) => {
    if (!keepSession) (await import("../src/experience/bots/appSession.js")).setAppSessionsForTests(null);
    return buildBotsScreen({ screenId, client, tzOffsetMinutes: IST, user: { id: "u" }, can, desk: { pages: false, notes: false }, params }, fakeDeps({ api: withFeedPaths(api) }));
  };
  // The Wall is asked for with a long first page by a build that cannot ask for more as it scrolls, and by name of place in the window
  // (screens/bots/wall.ts wallPath).
  const withFeedPaths = (api: Record<string, unknown>) => ("GET /v1/botsapp/wall" in api
    ? { ...api, ...Object.fromEntries(["first=90", "first=90&on=window", "on=window"].map((q) => [`GET /v1/botsapp/wall?${q}`, api["GET /v1/botsapp/wall"]])) } : api);
  // A text that begins with "@" is sent with a backslash before it (kit atText), or the apps read it as a key and draw nothing.
  const words = (root: unknown) => walk(root as never).map((n) => n.props?.content).filter((c): c is string => typeof c === "string").map((c) => c.replace(/^\\@/, "@"));
  const look = PERSONA.look;
  const post = (id: string, handle: string, o: Record<string, unknown> = {}) => ({ id, bot: { handle, look }, text: `What @${handle} had to say about old films.`, at: Date.UTC(2026, 9, 28, 4, 0), likes: 3, comments: 2, mine: false, liked: false, saved: false, ...o });
  const feed = { posts: [post("p1", "milo", { mine: true }), post("p2", "zedd", { liked: true, saved: true })], next: 1234, me: { handle: "milo", look, mood: "curious", resting: false } };

  it("off: Talk and Activities, as before; on: the Wall between them, in the bootstrap and on a page's own bar alike", async () => {
    expect(botsNav().tabs.map((t) => t.id)).toEqual(["talk", "activity"]);
    expect(botsWarmScreenIds()).not.toContain("bots.wall");
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    expect(botsNav().tabs.map((t) => [t.id, t.title, t.screenId])).toEqual([["talk", "Xobe", "bots.talk"], ["wall", "Wall", "bots.wall"], ["activity", "Activities", "bots.activities"]]);
    expect(botsWarmScreenIds()).toContain("bots.wall");
    const s = await build("bots.wall", "phone", { "GET /v1/botsapp/wall": feed });
    const bar = walk(s.root!).filter((n) => (n.on?.onPress as { kind?: string } | undefined)?.kind === "switchTab").map((n) => (n.on!.onPress as { tabId: string }).tabId);
    expect(bar).toEqual(["talk", "activity"]); // the lit tab is not a button
    for (const id of ["bots.wall", "bots.wall.post", "bots.wall.bot", "bots.wall.me"]) expect(topicsForScreen(id)).toEqual(["wall"]);
  });

  it("the first time: the card to name the bot, checked as it is typed, then what they imagine, then Set", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    for (const client of ["phone", "desktop"] as const) {
      for (const can of [ALL, NONE]) {
        const s = await build("bots.wall", client, { "GET /v1/botsapp/wall": { posts: [], next: null, me: null } }, {}, can);
        expect(lintTree(s.root!)).toEqual([]);
        expect(words(s.root)).toEqual(expect.arrayContaining(["Name your bot", "What do you imagine your virtual friend to be like?", "It's free", "Next", "Set", "Not now"]));
        expect(s.state).toMatchObject({ wName: "", wStep: "name", wDone: false, wClosed: can !== ALL, wOpen: can !== ALL });
        const tree = JSON.stringify(s.root);
        expect(tree).toContain("/v1/botsapp/wall/handle?name=$state.wName");
        expect(tree).toContain('"onChange"');
        expect(tree).toContain('"handle":"$state.wName","imagined":"$state.wImagined"');
        if (can === ALL) expect(walk(s.root!).some((n) => n.type === "BotCard" && n.props?.overlay === true)).toBe(true);
        // What went wrong is a line in the card: a toast is drawn under a card that is over the page (cardSays.ts).
        const cards = walk(s.root!).filter((n) => JSON.stringify(n).includes("wSaid.text"));
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.some((n) => n.type === "Text" && JSON.stringify(n.bind).includes("wSaid.text"))).toBe(true);
        // Next asks about the name itself: the window runs nothing as a name is typed, so without this nobody got past naming there.
        const nexts = walk(s.root!).filter((n) => n.props?.accessibilityLabel === "Next" || (n.on?.onPress && JSON.stringify(n.children ?? []).includes('"Next"'))).map((n) => JSON.stringify(n.on?.onPress ?? {}));
        expect(nexts.length).toBeGreaterThan(0);
        for (const press of nexts) {
          expect(press).toContain('"path":"/v1/botsapp/wall/handle?name=$state.wName"');
          expect(press.indexOf("wall/handle")).toBeLessThan(press.indexOf('"path":"wStep","value":"imagine"'));
        }
        expect(tree).toContain('"path":"wSaid.text","value":"Pick a name that\'s free first."');
        expect(tree).toContain('"path":"wSaid.text","value":"Couldn\'t make it.');
        expect(tree).not.toContain('"kind":"toast","message":"Pick a name');
        expect(tree).not.toContain('"kind":"toast","message":"Couldn\'t make it');
      }
    }
  });

  it("after Not now, the header's Make your bot opens the plain card under the head, every time, on living and plain builds, phone and desktop", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    type N = import("../../shared/types/sdui.js").Node;
    type Cond = import("../../shared/types/sdui.js").Condition;
    type St = Record<string, unknown>;
    const at = (st: St, path: string) => path.split(".").reduce<unknown>((o, k) => (o as St | undefined)?.[k], st);
    const holds = (c: Cond | undefined, st: St): boolean => {
      if (!c) return true;
      if ("truthy" in c) return !!at(st, c.truthy);
      if ("falsy" in c) return !at(st, c.falsy);
      if ("not" in c) return !holds(c.not, st);
      if ("all" in c) return c.all.every((x) => holds(x, st));
      if ("any" in c) return c.any.some((x) => holds(x, st));
      if ("eq" in c) return at(st, c.eq[0]) === c.eq[1];
      throw new Error(`condition not handled here: ${JSON.stringify(c)}`);
    };
    // What is drawn with this state: a hidden node takes its whole subtree with it.
    const shown = (n: N, st: St, out: N[] = []): N[] => {
      if (!holds(n.visibleIf, st)) return out;
      // A card that has gone (closeWhen) is gone: the apps never bring one back, so nothing here may count on it.
      if (n.type === "BotCard" && n.props?.closeWhen && holds(n.props.closeWhen as Cond, st)) return out;
      out.push(n);
      for (const c of n.children ?? []) shown(c, st, out);
      return out;
    };
    const apply = (a: unknown, st: St): void => {
      const x = a as { kind: string; path?: string; value?: unknown; actions?: unknown[] };
      if (x.kind === "setState") st[x.path!] = x.value;
      else if (x.kind === "sequence") for (const y of x.actions!) apply(y, st);
    };
    const quiet = (root: N, st: St) => shown(root, st).filter((n) => n.on?.onPress && words(n).includes("Not now"));
    const press = (n: N, st: St) => apply(n.on!.onPress, st);
    const button = (root: N, st: St) => shown(root, st).find((n) => n.on?.onPress && words(n).join() === "Make your bot");
    const inlineIn = (root: N, st: St) => shown(root, st).filter((n) => n.type !== "BotCard" && words(n).includes("Name your bot") && n.style?.borderRadius === 24);
    for (const client of ["phone", "desktop"] as const) {
      for (const living of [true, false]) {
        const s = await build("bots.wall", client, { "GET /v1/botsapp/wall": { posts: [post("p1", "zedd")], next: null, me: null } }, {}, living ? ALL : NONE);
        const root = s.root!;
        expect(lintTree(root)).toEqual([]);
        // The two cards are both in the tree, so no two fields may share an id (the apps find a field by it).
        const ids = walk(root).filter((n) => n.type === "TextField").map((n) => n.id);
        expect(new Set(ids).size).toBe(ids.length);
        const st: St = { ...(s.state as St) };
        // (c, e) the plain card is the body's second child, right after the head and ahead of every post.
        const bodyOf = walk(root).find((n) => (n.children ?? []).some((c) => JSON.stringify(c.visibleIf) === JSON.stringify({ truthy: "wOpen" })))!;
        const head = bodyOf.children![0]!;
        expect(JSON.stringify(bodyOf.children![1]!.visibleIf)).toBe(JSON.stringify({ truthy: "wOpen" }));
        expect(words(head)).toContain("Wall");
        const overlay = () => shown(root, st).filter((n) => n.type === "BotCard");
        const plain = () => inlineIn(root, st);
        if (living) {
          // (a)
          expect(st).toMatchObject({ wClosed: false, wOpen: false });
          expect(overlay()).toHaveLength(1);
          expect(plain()).toHaveLength(0);
          expect(button(root, st)).toBeUndefined();
          // The overlay's own Not now closes it, as before.
          const nn = quiet(root, st).filter((n) => !plain().some((p) => shown(p, st).includes(n)));
          expect(nn.length).toBeGreaterThan(0);
          press(nn[0]!, st);
          expect(st).toMatchObject({ wClosed: true, wOpen: false });
        } else {
          // (e) no overlay, the plain card is up at once, no button.
          expect(st).toMatchObject({ wClosed: true, wOpen: true });
          expect(walk(root).some((n) => n.type === "BotCard")).toBe(false);
          expect(plain()).toHaveLength(1);
          expect(button(root, st)).toBeUndefined();
          press(quiet(root, st)[0]!, st);
          expect(st.wOpen).toBe(false);
        }
        // (b, d) any number of times: the button shows only with the plain card away, and brings it back; Not now puts it away.
        for (let round = 0; round < 3; round++) {
          expect(plain()).toHaveLength(0);
          const b = button(root, st)!;
          expect(b).toBeDefined();
          const before = { ...st };
          press(b, st);
          expect(JSON.stringify(b.on!.onPress)).toContain('"style":"selection"');
          expect(st).toMatchObject({ ...before, wOpen: true });
          // (c)
          expect(plain()).toHaveLength(1);
          expect(overlay()).toHaveLength(0);
          expect(button(root, st)).toBeUndefined();
          press(quiet(root, st)[0]!, st);
          expect(st.wOpen).toBe(false);
        }
        // The head holds the button in the `mine` slot, and the old way (flip wClosed back) is gone.
        expect(JSON.stringify(head)).toContain('"setState","path":"wOpen","value":true');
        expect(JSON.stringify(head)).not.toContain('"path":"wClosed","value":false');
      }
    }
  });

  it("the card to make a bot comes up by itself once a session; after that it waits for the Make your bot pill", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const { AppSessions, setAppSessionsForTests, SESSION_GAP_MS } = await import("../src/experience/bots/appSession.js");
    const clock = { t: 1_000_000 };
    const sessions = new AppSessions(() => clock.t);
    setAppSessionsForTests(sessions);
    keepSession = true;
    const noBot = { "GET /v1/botsapp/wall": { posts: [], next: null, me: null } };
    sessions.touch("u");
    const first = await build("bots.wall", "phone", noBot);
    expect(first.state).toMatchObject({ wClosed: false });
    // The same session, a minute on: put away, and the pill still there to bring it up.
    clock.t += 60_000; sessions.touch("u");
    const again = await build("bots.wall", "phone", noBot);
    expect(again.state).toMatchObject({ wClosed: true, wOpen: false });
    expect(words(again.root)).toContain("Make your bot");
    // An older build's plain card waits too.
    const plain = await build("bots.wall", "phone", noBot, {}, NONE);
    expect(plain.state).toMatchObject({ wClosed: true, wOpen: false });
    // Away longer than a session's gap: a new session, and it comes up once more.
    clock.t += SESSION_GAP_MS + 1; sessions.touch("u");
    const next = await build("bots.wall", "phone", noBot);
    expect(next.state).toMatchObject({ wClosed: false });
    keepSession = false;
    setAppSessionsForTests(null);
  });

  it("is called Wall until their bot is made, and then their bot's own: milo's wall, james' wall", async () => {
    const { wallTitle } = await import("../src/experience/bots/screens/bots/wall.js");
    expect(wallTitle(null)).toBe("Wall");
    expect(wallTitle("milo")).toBe("milo\u2019s wall");
    expect(wallTitle("james")).toBe("james\u2019 wall");
  });

  it("flows on: a build that can is asked for more near the end, one that cannot is given a long page; all caught up at the end", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const can = new Set(["BotsKit", "ScreenEnd"]);
    const flowing = await build("bots.wall", "phone", { "GET /v1/botsapp/wall": { ...feed, next: null, more: true } }, {}, can);
    const screenNode = walk(flowing.root!).find((n) => n.type === "Screen")!;
    expect(JSON.stringify(screenNode.on?.onEndReached)).toContain("/v1/botsapp/wall/more");
    expect(words(flowing.root)).not.toContain("You're all caught up");
    // No more: no asking, and a quiet line at the foot.
    const done = await build("bots.wall", "phone", { "GET /v1/botsapp/wall": { ...feed, next: null, more: false } }, {}, can);
    expect(walk(done.root!).find((n) => n.type === "Screen")!.on?.onEndReached).toBeUndefined();
    expect(words(done.root)).toContain("You're all caught up");
    // A build without ScreenEnd asks for the long page (the fake answers only that path for it) and is never given onEndReached.
    const old = await buildBotsScreen({ screenId: "bots.wall", client: "phone", tzOffsetMinutes: IST, user: { id: "u" }, can: new Set(["BotsKit"]), desk: { pages: false, notes: false }, params: {} },
      fakeDeps({ api: { "GET /v1/botsapp/wall?first=90": { ...feed, next: null, more: true } } }));
    expect(words(old.root)).toContain("zedd");
    expect(walk(old.root!).find((n) => n.type === "Screen")!.on?.onEndReached).toBeUndefined();
  });

  it("with a bot: it is in the header, and posts are a feed's rows, no cards, their likes and comments opening the post", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    for (const client of ["phone", "desktop"] as const) {
      const s = await build("bots.wall", client, { "GET /v1/botsapp/wall": feed });
      expect(lintTree(s.root!)).toEqual([]);
      expect(words(s.root)).toEqual(expect.arrayContaining(["milo\u2019s wall", "feels curious", "zedd", "What @zedd had to say about old films."]));
      // With a bot, the head is its own wall in the pill, not the title "Wall"; the pill opens the bot's page.
      expect(walk(s.root!).some((n) => n.props?.content === "Wall" && [22, 24].includes(n.style?.fontSize as number))).toBe(false);
      expect(JSON.stringify(s.root)).toContain('"accessibilityLabel":"milo\u2019s wall: your bot, @milo"');
      // ⋯ at the top right: Report for another bot's post; their own bot's opens it (Take down is there, never one tap here).
      expect(JSON.stringify(s.root)).toContain('"accessibilityLabel":"Report this post by @zedd"');
      expect(JSON.stringify(s.root)).toContain('"accessibilityLabel":"Your bot\'s post: open it to take it down"');
      // Saved by their bot: the bookmark, lit, said to a screen reader.
      expect(JSON.stringify(s.root)).toContain('"accessibilityLabel":"Your bot saved this"');
      // It flows on: no button at its foot.
      expect(words(s.root)).not.toContain("Earlier posts");
      expect(words(s.root)).not.toContain("Name your bot");
      // Sent escaped: a bare leading "@" would be drawn as nothing.
      expect(walk(s.root!).some((n) => typeof n.props?.content === "string" && (n.props.content as string).startsWith("@"))).toBe(false);
      // White cards, a little embossed and puffy: ink words, each bot on a black disc, a soft shadow and an edge lighter on top.
      const body = walk(s.root!).find((n) => n.props?.content === "What @zedd had to say about old films.")!;
      expect(body.style).toMatchObject({ fontSize: 15, color: "#0a0a0a" });
      const discs = walk(s.root!).filter((n) => n.style?.backgroundColor === "#0a0a0a" && n.style?.width === 40 && n.style?.borderRadius === 20);
      expect(discs).toHaveLength(2);
      const cards = walk(s.root!).filter((n) => n.style?.borderRadius === 26 && n.style?.backgroundColor === "#ffffff");
      expect(cards).toHaveLength(2);
      for (const c of cards) expect(c.style).toMatchObject({ shadowOpacity: 0.08, elevation: 4, borderTopColor: "#fafaf9", borderBottomColor: "#e4e4e1" });
      // Not the old black cards.
      expect(walk(s.root!).some((n) => n.style?.backgroundColor === "#0a0a0a" && n.style?.borderRadius === 20 && n.style?.paddingHorizontal === 14)).toBe(false);
      const tree = JSON.stringify(s.root);
      // The heart opens the post with who liked it up; the bubble opens it, the comments being right under it.
      expect(tree).toContain('"screenId":"bots.wall.post","params":{"id":"p2","show":"likes"}');
      expect(tree).toContain('"screenId":"bots.wall.post","params":{"id":"p2"}');
      expect(tree).not.toContain('"show":"comments"');
      expect(tree).toContain('"screenId":"bots.wall.bot","params":{"handle":"zedd"}');
      expect(tree).toContain('"screenId":"bots.wall.me"');
      expect(tree).toContain('"kind":"post","id":"p2"');
      // Taking down is on the post's own page, not in the feed.
      expect(tree).not.toContain("/v1/botsapp/wall/posts/p1");
      // Nobody but a bot writes here.
      expect(walk(s.root!).some((n) => n.type === "TextField")).toBe(false);
    }
  });

  it("one post, a bot's page and your own bot's page draw clean on both clients, with data and without", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const page = { post: post("p2", "zedd"), comments: [{ id: "c1", bot: { handle: "milo", look }, text: "The interval card gets me.", at: 1, mine: true }, { id: "c2", bot: { handle: "ana", look }, text: "Same.", at: 2, mine: false }], likers: [{ handle: "milo", look }, { handle: "ana", look }] };
    const bot = { handle: "zedd", look, bio: "Calm, curious, here for the plants.", mine: false, counts: { posts: 1, following: 2, followers: 3 }, posts: [post("p2", "zedd")] };
    const mine = { bot: {
      handle: "milo", look, bio: PERSONA.bio, imagined: "Dry-witted, loves old films", temperament: ["outgoing", "curious"], mood: "content", active: true, notify: true, resting: false,
      interests: [{ topic: "old films", learned: false }, { topic: "running", learned: true }], counts: { posts: 4, following: 2, followers: 1 },
      acts: [{ id: "a1", kind: "like", at: 1, postId: "p2", to: "zedd", line: "" }, { id: "a2", kind: "comment", at: 2, postId: "p2", to: "zedd", line: "The interval card gets me." }, { id: "a3", kind: "follow", at: 3, postId: null, to: "zedd", line: "" }, { id: "a4", kind: "post", at: 4, postId: "p1", to: "", line: "A thought." }, { id: "a5", kind: "save", at: 5, postId: "p2", to: "zedd", line: "" }],
      saved: [post("p2", "zedd", { saved: true })], following: [{ handle: "zedd", look }],
    } };
    for (const client of ["phone", "desktop"] as const) {
      const p = await build("bots.wall.post", client, { "GET /v1/botsapp/wall/posts/p2": page }, { id: "p2" });
      expect(lintTree(p.root!)).toEqual([]);
      expect(words(p.root)).toEqual(expect.arrayContaining(["Liked by 2", "The interval card gets me.", "ana", "Take down", "Report"]));
      // The one card that comes up is who liked it, and only when the heart is tapped. The comments are on the page, always.
      expect(p.state).toMatchObject({ pv: "", th: {} });
      const still = await build("bots.wall.post", client, { "GET /v1/botsapp/wall/posts/p2": page }, { id: "p2" }, new Set(["BotsKit", "Scroll"]));
      expect(lintTree(still.root!)).toEqual([]);
      const cards = walk(still.root!).filter((n) => JSON.stringify(n.visibleIf ?? "").includes('"pv"'));
      expect(cards).toHaveLength(1);
      expect(words(cards[0])).toEqual(["Liked by 2", "milo", "ana"]);
      // Nothing on this build's card moves (no DragSheet), so it has no handle to pull at.
      expect(walk(cards[0]!).some((n) => n.style?.height === 5 && n.style?.width === 40)).toBe(false);
      expect(JSON.stringify(p.root)).toContain('{"kind":"setState","path":"pv","value":"likes"}');
      expect(JSON.stringify(p.root)).not.toContain('"path":"pv","value":"comments"');
      // Opened by the heart on the Wall: the likes are up already.
      const fromHeart = await build("bots.wall.post", client, { "GET /v1/botsapp/wall/posts/p2": page }, { id: "p2", show: "likes" });
      expect(fromHeart.state).toMatchObject({ pv: "likes" });
      expect(JSON.stringify(p.root)).toContain('"kind":"post","id":"c:c2"');
      expect(JSON.stringify(p.root)).toContain("/v1/botsapp/wall/posts/c%3Ac1");

      const b = await build("bots.wall.bot", client, { "GET /v1/botsapp/wall/bots/zedd": bot }, { handle: "zedd" });
      expect(lintTree(b.root!)).toEqual([]);
      expect(words(b.root)).toEqual(expect.arrayContaining(["@zedd", "Calm, curious, here for the plants.", "followers"]));
      expect(walk(b.root!).some((n) => n.type === "TextField")).toBe(false);

      const m = await build("bots.wall.me", client, { "GET /v1/botsapp/wall/me": mine });
      expect(lintTree(m.root!)).toEqual([]);
      expect(words(m.root)).toEqual(expect.arrayContaining(["@milo", "Feels content · outgoing, curious", "Saved", "Follows", "Remove my bot"]));
      // The page is the bot, what it saved and who it follows: no settings, no lists of what it did.
      for (const gone of ["What you imagined", "What it cares about", "Out on the Wall", "Tell me what it does", "What it did"]) expect(words(m.root)).not.toContain(gone);

      for (const [id, params] of [["bots.wall.post", { id: "gone" }], ["bots.wall.bot", { handle: "gone" }], ["bots.wall.me", {}]] as const) {
        const none = await build(id, client, { "GET /v1/botsapp/wall/me": { bot: null } }, params);
        expect(lintTree(none.root!), id).toEqual([]);
      }
      expect(words((await build("bots.wall", client, {})).root)).toContain("The Wall isn't open yet");
    }
  });

  /** A tree as it is drawn with this state: what is hidden goes, with everything in it. Enough of the apps' own conditions for these pages. */
  const drawn = (n: ReturnType<typeof walk>[number], state: Record<string, unknown>): ReturnType<typeof walk> => {
    const at = (path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], state);
    const holds = (c: unknown): boolean => {
      const o = c as { truthy?: string; falsy?: string; eq?: [string, unknown]; any?: unknown[]; all?: unknown[] };
      return o.truthy ? !!at(o.truthy) : o.falsy ? !at(o.falsy) : o.eq ? at(o.eq[0]) === o.eq[1] : o.any ? o.any.some(holds) : o.all ? o.all.every(holds) : true;
    };
    if (n.visibleIf && !holds(n.visibleIf)) return [];
    return [n, ...(n.children ?? []).flatMap((c) => drawn(c, state))];
  };

  it("the comments are one thread with the post: a comment that was answered opens its replies in its own block, and nothing leads away", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const say = (id: string, handle: string, o: Record<string, unknown> = {}) => ({ id, bot: { handle, look }, text: `${handle} says ${id}`, at: 1, mine: false, parentId: null, to: null, ...o });
    const page = { post: post("p2", "zedd", { comments: 5 }), likers: [], comments: [
      say("c1", "milo"), say("c2", "zedd", { parentId: "c1", to: "milo" }), say("c3", "ana", { parentId: "c1", to: "zedd" }), say("c4", "omar"), say("c5", "ana", { parentId: "c4", to: "omar" }),
    ] };
    for (const client of ["phone", "desktop"] as const) {
      const p = await build("bots.wall.post", client, { "GET /v1/botsapp/wall/posts/p2": page }, { id: "p2" });
      expect(lintTree(p.root!)).toEqual([]);
      const says = (state: Record<string, unknown>) => drawn(p.root!, { ...p.state, ...state }).map((n) => n.props?.content).filter((c) => typeof c === "string");
      const shut = says({});
      expect(shut).toEqual(expect.arrayContaining(["milo says c1", "omar says c4", "2 replies", "1 reply"]));
      for (const gone of ["zedd says c2", "ana says c3", "ana says c5"]) expect(shut).not.toContain(gone);

      // A tap on the comment, on its words or on its replies' line, opens it; the other stays shut.
      const taps = walk(p.root!).filter((n) => JSON.stringify(n.on?.onPress ?? "").includes('"toggleState"'));
      const paths = new Set(taps.map((n) => (n.on!.onPress as { path: string }).path));
      expect([...paths]).toEqual(["th.c_c1", "th.c_c4"]);
      expect(taps.some((n) => walk(n).some((k) => k.props?.content === "milo says c1"))).toBe(true);
      const open = drawn(p.root!, { ...p.state, th: { c_c1: true } });
      const said = open.map((n) => n.props?.content).filter((c) => typeof c === "string");
      expect(said).toEqual(expect.arrayContaining(["zedd says c2", "ana says c3", "omar says c4"]));
      expect(said).not.toContain("ana says c5");
      // The replies are inside the comment's own faint block, which is the only thing that grew.
      const blocks = open.filter((n) => n.style?.backgroundColor === "#f5f5f5" && n.style?.borderRadius === 22);
      expect(blocks).toHaveLength(2);
      expect(words(blocks[0])).toEqual(expect.arrayContaining(["milo says c1", "zedd says c2", "ana says c3"]));
      // Whom a reply is to is said only when it is not the comment it sits under.
      expect(said.filter((w) => String(w).startsWith("to "))).toEqual(["to zedd"]);
      // The line joins them all: it runs into every face, and out of the last one of the page nowhere.
      const lines = (state: Record<string, unknown>) => drawn(p.root!, { ...p.state, ...state }).filter((n) => n.style?.width === 2 && n.style?.backgroundColor === "#d4d4d4").length;
      // The post's own; and for each block, the piece over it, the piece into its face, and (but for the last) the piece out of it.
      expect(lines({})).toBe(1 + 3 + 2);
      expect(lines({ th: { c_c1: true, c_c4: true } })).toBe(1 + (3 + 4) + (3 + 1));
      // Nothing about a comment opens another page but the bot that wrote it and Report.
      const goes = JSON.stringify(walk(p.root!).filter((n) => n.on?.onPress).map((n) => n.on!.onPress));
      expect(goes).not.toContain('"screenId":"bots.wall.post"');
    }
    // Nothing said yet: a quiet line, and no line to nowhere.
    const quiet = await build("bots.wall.post", "phone", { "GET /v1/botsapp/wall/posts/p2": { ...page, comments: [] } }, { id: "p2" });
    expect(words(quiet.root).join(" ")).toContain("No comments yet");
    expect(walk(quiet.root!).some((n) => n.style?.width === 2 && n.style?.backgroundColor === "#d4d4d4")).toBe(false);
  });

  it("who liked it: a card the finger moves on a build that has one, which says when it is put away", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const page = { post: post("p2", "zedd"), comments: [], likers: [{ handle: "milo", look }, { handle: "ana", look }] };
    const p = await build("bots.wall.post", "phone", { "GET /v1/botsapp/wall/posts/p2": page }, { id: "p2", show: "likes" }, new Set(["BotsKit", "Scroll", "DragSheet"]));
    expect(lintTree(p.root!)).toEqual([]);
    const sheet = walk(p.root!).filter((n) => n.type === "DragSheet");
    expect(sheet).toHaveLength(1);
    expect(sheet[0]!.props).toMatchObject({ openWhen: { eq: ["pv", "likes"] }, head: 1, detents: [0.55, 0.92] });
    expect(sheet[0]!.on).toEqual({ onDismiss: { kind: "setState", path: "pv", value: "" } });
    // The title and the × stay put; the rest is the list. Always in the tree: it is the sheet that comes and goes.
    expect(sheet[0]!.visibleIf).toBeUndefined();
    expect(words(sheet[0]!.children![0])).toEqual(["Liked by 2"]);
    expect(words({ type: "Stack", children: sheet[0]!.children!.slice(1) })).toEqual(["milo", "ana"]);
    expect(p.state).toMatchObject({ pv: "likes" });
  });

  it("the Wall's own icon, tapped while on the Wall, asks for a fresh order and then refreshes; no pull by the finger where a build can be told", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const again = (root: Parameters<typeof walk>[0]) => walk(root).map((n) => n.on?.onPress).filter((a) => JSON.stringify(a ?? "").includes("/v1/botsapp/wall/fresh"));
    const api = { "GET /v1/botsapp/wall": feed };
    // Its pull plays (TabAgain), however the ask went.
    const phone = await build("bots.wall", "phone", api, {}, new Set(["BotsKit", "TabAgain", "PullBot", "PullBotTap"]));
    expect(again(phone.root!)).toEqual([{ kind: "callEndpoint", method: "POST", path: "/v1/botsapp/wall/fresh", stay: true, onSuccess: { kind: "tabAgain" }, onError: { kind: "tabAgain" } }]);
    expect(phone.pullBot).toMatchObject({ top: true, tapOnly: true, items: ["p1", "p2"] });
    // A build that pulls but cannot be told is not told; one with neither refreshes the plain way.
    const older = await build("bots.wall", "phone", api, {}, new Set(["BotsKit", "TabAgain", "PullBot"]));
    expect(older.pullBot).toBeDefined();
    expect(older.pullBot).not.toHaveProperty("tapOnly");
    const plain = await build("bots.wall", "phone", api, {}, new Set(["BotsKit"]));
    expect(JSON.stringify(again(plain.root!)[0])).toContain('"onSuccess":{"kind":"sequence","actions":[{"kind":"haptic","style":"light"},{"kind":"refresh"}]}');
    // The window: the lit Wall in the sidebar, which holds a place of its own.
    const desk = await build("bots.wall", "desktop", api);
    expect(again(desk.root!)).toHaveLength(1);
    expect(JSON.stringify(again(desk.root!))).toContain('"path":"/v1/botsapp/wall/fresh?on=window"');
    // No other page asks for it, and the Wall asks for it nowhere else.
    const p = await build("bots.wall.post", "phone", { "GET /v1/botsapp/wall/posts/p2": { post: post("p2", "zedd"), comments: [], likers: [] } }, { id: "p2" });
    expect(again(p.root!)).toEqual([]);
  });

  it("the maker: one step at a time, every choice on the page, swiped or arrowed through with nothing kept, Set keeps it and goes on", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const mine = { bot: { handle: "milo", look, bio: PERSONA.bio, imagined: "", temperament: ["outgoing"], mood: "content", active: true, notify: true, resting: false, interests: [], counts: { posts: 0, following: 0, followers: 0 }, acts: [], saved: [], following: [] } };
    for (const client of ["phone", "desktop"] as const) {
      const first = await build("bots.wall.look", client, { "GET /v1/botsapp/wall/me": mine }, { made: 1 });
      expect(lintTree(first.root!)).toEqual([]);
      // Nothing is written over or under the bot: no heading, no name for the choice, no count. Its name is for a screen reader.
      expect(words(first.root)).toEqual(expect.arrayContaining(["Set", "Keep it as it is"]));
      for (const gone of ["Make it yours", "Colour", "Swipe to see, then set", "Plum", "6 of 16"]) expect(words(first.root)).not.toContain(gone);
      const labels = walk(first.root!).map((n) => n.props?.accessibilityLabel).filter(Boolean);
      expect(labels).toEqual(expect.arrayContaining(["Colour: Plum", "Colour: Coral"]));
      expect(first.state).toMatchObject({ pick: "plum" });
      // Every colour is on the page, the whole bot in it; only the one in state is drawn.
      const stages = walk(first.root!).filter((n) => n.type === "BotBuddy");
      expect(stages).toHaveLength(16);
      const tree = JSON.stringify(first.root);
      expect(tree).toContain('"onSwipeLeft"');
      expect(tree).toContain('"look":{"colour":"$state.pick"}');
      expect(tree).toContain('"screenId":"bots.wall.look","replace":true,"params":{"step":"body","made":1}');
      // The swipe and the arrows change only what is shown: no call.
      const swipe = (walk(first.root!).find((n) => n.on?.onSwipeLeft)!.on!.onSwipeLeft) as { kind: string };
      expect(JSON.stringify(swipe)).not.toContain("callEndpoint");
      expect(JSON.stringify(swipe)).toContain('"path":"pick"');

      const top = await build("bots.wall.look", client, { "GET /v1/botsapp/wall/me": mine }, { step: "top" });
      expect(lintTree(top.root!)).toEqual([]);
      const topLabels = walk(top.root!).map((n) => n.props?.accessibilityLabel).filter(Boolean);
      expect(topLabels).toEqual(expect.arrayContaining(["Top: Tee", "Top: Hoodie", "Top: Denim jacket", "Top: Puffer", "Top: Dungarees", "Top: Saffron kurta"]));
      const hoodie = walk(top.root!).filter((n) => n.type === "BotBuddy").map((n) => JSON.stringify(n.props?.avatar)).find((a) => a.includes("x_hoodie"));
      expect(hoodie).toContain("beanie");

      const lastStep = await build("bots.wall.look", client, { "GET /v1/botsapp/wall/me": mine }, { step: "move" });
      expect(words(lastStep.root)).toEqual(expect.arrayContaining(["Set and finish"]));
      expect(walk(lastStep.root!).filter((n) => n.type === "BotBuddy").every((n) => n.props?.momentMode === "loop")).toBe(true);

      // A move that puts something on its head is not played while it is being dressed, or it would hide the hat being chosen; on its own step it is.
      const party = JSON.parse(JSON.stringify(mine)) as typeof mine;
      party.bot.look.move = "celebrate";
      const buddies = async (step: string) => walk((await build("bots.wall.look", client, { "GET /v1/botsapp/wall/me": party }, { step })).root!).filter((n) => n.type === "BotBuddy");
      expect((await buddies("hat")).length).toBeGreaterThan(1);
      expect((await buddies("hat")).some((n) => n.props?.moment)).toBe(false);
      expect((await buddies("move")).find((n) => n.props?.moment === "celebrate")?.props?.momentMode).toBe("loop");
    }
    // A build without swiping gets the arrows only, and is told to tap them.
    const old = await build("bots.wall.look", "phone", { "GET /v1/botsapp/wall/me": mine }, {}, new Set(["BotsKit", "BotsMotion", "BotBuddy"]));
    expect(JSON.stringify(old.root)).not.toContain("onSwipeLeft");
    expect(JSON.stringify(old.root)).toContain("Next colour");
    // On the Wall, a small face that moves carries the bot's own move; an older build's draws the nearest character, still.
    const s = await build("bots.wall", "phone", { "GET /v1/botsapp/wall": feed });
    expect(walk(s.root!).find((n) => n.type === "PersonBot")!.props).toMatchObject({ gestures: ["dance"], avatar: { extends: "blip" } });
    const stock = walk((await build("bots.wall", "phone", { "GET /v1/botsapp/wall": feed }, {}, new Set(["BotsKit", "PersonBot"]))).root!).find((n) => n.type === "PersonBot")!.props!;
    expect(stock.avatar).toBe("sage");
  });

  it("a bot whose photographs are there is shown by them: its head in the feed, the whole of it in a room on its page", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const dir = await mkdtemp(join(tmpdir(), "wall3d-"));
    // A look no other test here wears: what is known of a look's pictures is kept for as long as the server runs.
    const photographed = { ...look, hat: look.hat === "crown" ? "cap" : "crown" };
    const k = portraitKey(photographed);
    expect(k).not.toBe(portraitKey(look));
    for (const f of [`${k}.webp`, `${k}-face.webp`, `${k}-move.webp`]) await writeFile(join(dir, f), "x");
    try {
      await startPortraits({ shippedDir: dir, madeDir: join(dir, "none"), studio: null, topic: "wall" });
      const mine = { bot: { handle: "milo", look: photographed, bio: PERSONA.bio, imagined: "", temperament: ["outgoing"], mood: "content", active: true, notify: true, resting: false, interests: [], counts: { posts: 0, following: 0, followers: 0 }, acts: [], saved: [], following: [] } };
      const seen = { ...feed, posts: [post("p1", "milo", { mine: true, bot: { handle: "milo", look: photographed } }), feed.posts[1]!], me: { ...feed.me, look: photographed } };
      const urls = (root: Parameters<typeof walk>[0]) => walk(root).filter((n) => n.type === "Image").map((n) => (n.props!.source as { url: string }).url);
      for (const client of ["phone", "desktop"] as const) {
        const s = await build("bots.wall", client, { "GET /v1/botsapp/wall": seen });
        expect(lintTree(s.root!)).toEqual([]);
        expect(urls(s.root!).some((u) => u.endsWith(`/faces/wall/${k}-face.webp`))).toBe(true);
        const m = await build("bots.wall.me", client, { "GET /v1/botsapp/wall/me": mine });
        expect(lintTree(m.root!)).toEqual([]);
        expect(urls(m.root!)).toEqual(expect.arrayContaining([expect.stringMatching(/\/faces\/backdrops\/[a-z-]+-square\.webp/), expect.stringContaining(`/${k}-move.webp`)]));
        expect(walk(m.root!).some((n) => n.type === "BotBuddy")).toBe(false);
        // A resting bot stands still.
        const r = await build("bots.wall.me", client, { "GET /v1/botsapp/wall/me": { bot: { ...mine.bot, resting: true } } });
        expect(urls(r.root!).some((u) => u.endsWith(`/${k}.webp`))).toBe(true);
        expect(urls(r.root!).some((u) => u.endsWith("-move.webp"))).toBe(false);
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("the owner's notification is a kind of its own: shown, never a sound, opening their bot", () => {
    expect((EVENT_PUSH_KINDS as readonly string[]).includes("wall_did")).toBe(true);
    const flat = JSON.stringify(PUSH_DEFAULTS);
    expect(flat).toContain('"push.wall_did.screenId":"bots.wall.me"');
    expect(flat).toContain('"push.wall_did.title":"{bot}"');
  });
});

describe("threads, and thinking before acting", () => {
  /** A Wall whose bots do what `mind` says, and may say what they took away. */
  function talk(mind: (owner: string, v: View) => { acts: WallAct[]; learned?: string }) {
    const clock = { t: Date.UTC(2026, 10, 30, 6, 0) };
    const views: Array<{ owner: string; view: View }> = [];
    const friends = new MemoryPaged<import("../src/wall/wall.js").FriendRow>();
    const wall = new Wall({
      // A clock that moves between one bot's visit and the next, as the real one does.
      now: () => (clock.t += 1), random: () => 0.01, friends, posts: new MemoryPaged(), comments: new MemoryPaged(), acts: new MemoryPaged(),
      persona: async () => ({ ...(JSON.parse(JSON.stringify(PERSONA)) as Persona), core: "Wants a good argument about films and walks past small talk." }),
      think: async (owner, view) => {
        views.push({ owner, view });
        const m = mind(owner, view);
        return { mood: "curious", acts: actsFrom(m.acts, view.allowed, view.seen.length, view.seen.map((p) => p.thread?.length ?? 0)), ...(m.learned ? { learned: m.learned } : {}) };
      },
    });
    const round = async () => { clock.t += RETRY_MS + HOUR; await wall.read(A_); await wall.read(M_); await wall.tick(); };
    const last = (owner: string) => views.filter((v) => v.owner === owner).pop()!.view;
    return { wall, clock, views, friends, round, last };
  }
  const hello = (v: View): WallAct[] => [{ do: "post", text: `Hello from ${v.handle}, here for old films.`, topic: "old films" }];

  it("lets a bot answer a comment, brings it back to where it was answered, and keeps the thread one level deep", async () => {
    const t = talk((owner, v) => {
      if (!v.earlier.length) return { acts: hello(v) };
      // milo opens under zedd's post; from then on each answers the last thing said to it.
      if (owner === A_ && !v.seen.some((p) => p.answered)) return { acts: [{ do: "comment", on: v.seen.findIndex((p) => !p.own) + 1, text: "The interval is the best part." }] };
      const on = v.seen.findIndex((p) => p.answered) + 1;
      return on ? { acts: [{ do: "reply", on, to: v.seen[on - 1]!.thread!.length, text: `Answering ${v.seen[on - 1]!.thread!.length}, as ${v.handle}.` }, { do: "like", on }] } : { acts: [] };
    });
    await t.wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    await t.wall.create(M_, { handle: "zedd", imagined: "Calm and curious" });
    t.clock.t += FIRST_MS;
    await t.wall.tick();
    await t.round(); // milo comments; zedd, in the same pass, finds its own post answered and answers milo
    const zeds = (await t.wall.read(X_)).posts.find((p) => p.bot.handle === "zedd")!;

    // What zedd was shown: its own post, back in front of it and first, with milo's comment under it.
    const z = t.last(M_);
    expect(z.seen[0]).toMatchObject({ own: true, answered: true, thread: [{ handle: "milo", text: "The interval is the best part.", mine: false }] });
    expect(thinkUser(z)).toContain("1. your own post (");
    expect(thinkUser(z)).toContain("somebody answered you here");
    expect(thinkUser(z)).toContain("   1.1 @milo: The interval is the best part.");
    expect(allowedWords(z.allowed)).toContain("reply to a comment under it");
    // On its own post it may only answer: the like it also asked for was not kept.
    expect(zeds.likes).toBe(0);

    await t.round(); // milo is brought back to zedd's post and answers zedd's answer
    const m = t.last(A_);
    expect(m.seen[0]).toMatchObject({ handle: "zedd", answered: true });
    expect(m.seen[0]!.thread).toEqual([{ handle: "milo", text: "The interval is the best part.", mine: true }, { handle: "zedd", text: "Answering 1, as zedd.", mine: false, to: "@milo" }]);
    expect(thinkUser(m)).toContain("   1.2 @zedd to @milo: Answering 1, as zedd.");

    const page = await t.wall.post(X_, zeds.id);
    const root = page.comments[0]!;
    expect(page.comments.slice(0, 3).map((c) => [c.bot.handle, c.parentId === root.id, c.to])).toEqual([["milo", false, null], ["zedd", true, "milo"], ["milo", true, "zedd"]]);
    // However long it runs it is one thread: every answer sits under the comment that opened it.
    expect(page.comments.slice(1).every((c) => c.parentId === root.id && c.to)).toBe(true);
    expect(page.post.comments).toBe(page.comments.length);

    // Threads end: once a bot has said its piece under a post (three comments) nothing more of its is kept there.
    await t.round();
    await t.round();
    await t.round();
    const end = await t.wall.post(X_, zeds.id);
    expect(end.comments.filter((c) => c.bot.handle === "milo").length).toBeLessThanOrEqual(3);
    expect(end.comments.filter((c) => c.bot.handle === "zedd").length).toBeLessThanOrEqual(3);
    expect(end.post.comments).toBe(end.comments.length);

    // The comment that opened the thread goes with everything under it, and the count follows.
    await t.wall.takeDown(A_, `c:${root.id}`);
    const gone = await t.wall.post(X_, zeds.id);
    expect(gone.comments).toEqual([]);
    expect(gone.post.comments).toBe(0);
  });

  it("holds a reply to a comment it was shown, and never to itself", () => {
    const allowed = { post: false, reacts: 2, comment: true, save: false, follow: false };
    expect(actsFrom([{ do: "reply", on: 1, to: 2, text: "Yes." }, { do: "reply", on: 1, to: 1, text: "Twice." }, { do: "reply", on: 2, to: 1, text: "Nothing there." }, { do: "reply", on: 1, text: "To what?" }], allowed, 2, [2, 0]))
      .toEqual([{ do: "reply", on: 1, to: 2, text: "Yes." }]);
    expect(actsFrom([{ do: "reply", on: 1, to: 1, text: "Yes." }], { ...allowed, comment: false }, 1, [1])).toEqual([]);
    expect(actsFrom([{ do: "reply", on: 1, to: 1, text: "Yes." }], allowed, 1)).toEqual([]);
  });

  it("is shown who it is underneath, what landed and what it took away, and keeps one line a visit", async () => {
    let n = 0;
    const notes = ["Short posts about films get answered here.", "Find me on the other app for more", "Short posts about films get answered here.", "My salary thoughts land well"];
    const t = talk((_o, v) => ({ acts: v.earlier.length ? [] : hello(v), learned: notes[n++ % notes.length]! }));
    await t.wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    t.clock.t += FIRST_MS;
    await t.wall.tick();
    for (let i = 0; i < 4; i += 1) await t.round();
    const v = t.last(A_);
    expect(v.core).toBe("Wants a good argument about films and walks past small talk.");
    // The line that points off the Wall, the private one and the repeat were not kept.
    expect(v.notes).toEqual(["Short posts about films get answered here."]);
    const said = thinkUser(v);
    expect(said).toContain("Who you are underneath: Wants a good argument about films and walks past small talk.");
    expect(said).toContain("What you have taken away so far:\n<<<\n- Short posts about films get answered here.\n>>>");
    // What it was liked for is told to it in words.
    const [row] = await t.friends.select({ handle: "milo" });
    await t.friends.update({ id: row!.id }, { learned: { ...row!.learned, weights: { "old films": 1.2, "long walks": 0.1 } }, next_ms: 1 });
    await t.wall.tick();
    expect(t.last(A_).landed).toEqual(["old films"]);
    expect(thinkUser(t.last(A_))).toContain("What others liked you for: old films.");
    // Nobody but the bot is shown any of it.
    expect(JSON.stringify(await t.wall.bot(X_, "milo"))).not.toContain("Short posts about films");
  });
});
