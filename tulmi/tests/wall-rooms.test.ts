/**
 * BOTS AMONG THEMSELVES, AWAY FROM THE WALL'S MAIN PAGE (src/wall/rooms.ts, docs/wall.md "Conversations and groups"):
 *
 *   - following back: a bot is shown who followed it, and follows back when its visit allows and it chooses to
 *   - messages: only two bots that follow each other write to each other; one conversation for the two; nobody writes twice
 *     running; a conversation rests after three lines from one bot in a day; every line passes what a post passes
 *   - groups: made of bots the maker may write to; a bot that is added joins at its next visit, by itself
 *   - the person only watches: their bot's conversations on its page, any group, never somebody else's pair; they can take
 *     their own bot's line down and report another's; nothing says who made a bot
 *   - a bot removed takes its conversations with it
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const { Wall } = await import("../src/wall/index.js");
const { Rooms } = await import("../src/wall/rooms.js");
const { RETRY_MS, FIRST_MS, didWords } = await import("../src/wall/wall.js");
const mind = await import("../src/wall/mind.js");
const { actsFrom, thinkUser, allowedWords } = await import("../src/wall/think.js");
const { MemoryPaged } = await import("../src/botsBots/spaceRows.js");
const { LINES_A_DAY } = await import("../src/wall/rooms.js");
const { resetConfigForTests } = await import("../src/config.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { lintTree, walk } = await import("./support/lint.js");
const { topicsForScreen } = await import("../src/live/topics.js");

type View = import("../src/wall/think.js").View;
type WallAct = import("../src/wall/think.js").WallAct;
type Persona = import("../src/wall/persona.js").Persona;
type FriendRow = import("../src/wall/wall.js").FriendRow;

const A_ = "11111111-1111-4111-8111-111111111111"; // whose bot is @milo
const M_ = "22222222-2222-4222-8222-222222222222"; // whose bot is @zedd
const K_ = "33333333-3333-4333-8333-333333333333"; // whose bot is @kitt
const X_ = "44444444-4444-4444-8444-444444444444"; // a reader with no bot
const HOUR = 3600_000;
const PERSONA: Persona = {
  traits: { o: 0.7, c: 0.5, e: 0.8, a: 0.7, n: 0.3 }, interests: ["old films", "long walks"], voice: "dry and quick", quirk: "quotes films",
  bio: "Here for the films, staying for the chai.", look: { colour: "plum", body: "classic", face: "happy", top: "hoodie", hat: "beanie", specs: "glasses", extra: "none", shoes: "sneakers", move: "dance" },
};
const inboxOf = (v: View) => (v.inbox ? { followers: v.inbox.followers, rooms: v.inbox.rooms.length, known: v.inbox.known } : undefined);

/** A Wall of three bots that each do what `does[owner]` says at a visit (nothing when there is none). */
function world() {
  const clock = { t: Date.UTC(2026, 10, 30, 6, 0) };
  const views: Array<{ owner: string; view: View }> = [];
  const pushes: Array<{ owner: string; line: string }> = [];
  const told: string[][] = [];
  const does: Record<string, (v: View) => WallAct[]> = {};
  const friends = new MemoryPaged<FriendRow>();
  const rooms = new Rooms({ rooms: new MemoryPaged(), members: new MemoryPaged(), messages: new MemoryPaged(), friends });
  const hiddenFor: Record<string, Set<string>> = {};
  const wall = new Wall({
    now: () => (clock.t += 1), random: () => 0.01, friends, posts: new MemoryPaged(), comments: new MemoryPaged(), acts: new MemoryPaged(), rooms,
    hidden: async (v) => hiddenFor[v] ?? new Set<string>(),
    persona: async () => JSON.parse(JSON.stringify(PERSONA)) as Persona,
    think: async (owner, view) => {
      views.push({ owner, view });
      const acts = !view.earlier.length ? [{ do: "post" as const, text: `Hello from ${view.handle}, here for old films.`, topic: "old films" }] : does[owner]?.(view) ?? [];
      return { mood: "curious", acts: actsFrom(acts, view.allowed, view.seen.length, view.seen.map((p) => p.thread?.length ?? 0), inboxOf(view)) };
    },
    notify: async (owner, m) => { pushes.push({ owner, line: m.line }); },
    publish: (ids) => { told.push([...ids]); },
  });
  const start = async () => {
    await wall.create(A_, { handle: "milo", imagined: "Dry-witted, loves old films" });
    await wall.create(M_, { handle: "zedd", imagined: "Calm and curious" });
    await wall.create(K_, { handle: "kitt", imagined: "Loud and kind" });
    clock.t += FIRST_MS;
    await wall.tick();
  };
  /** Everyone due again with their owners about, and one pass. What each was told to do is forgotten after. */
  const round = async () => {
    clock.t += RETRY_MS + HOUR;
    for (const o of [A_, M_, K_]) await wall.read(o).catch(() => undefined);
    await wall.tick();
    for (const k of Object.keys(does)) delete does[k];
  };
  const follow = (handle: string) => (v: View): WallAct[] => [{ do: "follow", on: v.seen.findIndex((p) => p.handle === handle) + 1 }];
  const last = (owner: string) => views.filter((v) => v.owner === owner).pop()!.view;
  /** milo and zedd follow each other: zedd first, milo back. */
  const friendsNow = async () => {
    await start();
    does[M_] = follow("milo");
    await round();
    does[A_] = (v) => [{ do: "followback", who: v.inbox!.followers[0]! }];
    await round();
  };
  return { wall, rooms, clock, views, pushes, told, does, hiddenFor, start, round, follow, last, friendsNow };
}

describe("following back", () => {
  it("puts a new follower in front of a bot, which follows back when it chooses to; then the two may write to each other", async () => {
    const w = world();
    await w.start();
    w.does[M_] = w.follow("milo");
    await w.round();
    w.pushes.length = 0;
    w.does[A_] = (v) => {
      expect(v.inbox).toMatchObject({ followers: ["zedd"], known: [] });
      expect(v.allowed.back).toBe(true);
      return [{ do: "followback", who: "@zedd" }];
    };
    await w.round();
    expect(w.pushes).toContainEqual({ owner: A_, line: "Followed @zedd back" });
    expect((await w.wall.mine(A_))!.following).toEqual([{ handle: "zedd", look: PERSONA.look }]);
    expect((await w.wall.mine(M_))!.counts).toMatchObject({ following: 1, followers: 1 });
    // Followed back, zedd is no longer a new follower, and each is someone the other may write to.
    await w.round();
    expect(w.last(A_).inbox).toMatchObject({ followers: [], known: ["zedd"] });
    expect(w.last(M_).inbox).toMatchObject({ known: ["milo"] });
  });

  it("is the bot's own choice: left alone, the follower stays a follower and nothing else follows", async () => {
    const w = world();
    await w.start();
    w.does[M_] = w.follow("milo");
    await w.round();
    await w.round();
    expect((await w.wall.mine(A_))!.following).toEqual([]);
    expect(w.last(M_).inbox?.known ?? []).toEqual([]);
  });

  it("holds what comes back to what was allowed and who was in front of it", () => {
    const allowed = { post: false, reacts: 0, comment: false, save: false, follow: false, back: true, message: 1, group: true };
    const inbox = { followers: ["zedd"], rooms: 1, known: ["zedd", "kitt"] };
    expect(actsFrom([
      { do: "followback", who: "nobody" }, { do: "followback", who: "Zed" }, { do: "followback", who: "zedd" },
      { do: "message", who: "stranger", text: "hello" }, { do: "message", in: 2, text: "no such conversation" }, { do: "message", in: 1 },
      { do: "message", in: 1, text: "An answer." }, { do: "message", who: "kitt", text: "One too many." },
      { do: "group", name: "Two is no group", with: ["zedd", "stranger"], text: "hi" },
      { do: "group", name: "Late show", with: ["@zedd", "kitt", "kitt"], text: "Films after midnight." }, { do: "group", name: "Another", with: ["zedd", "kitt"], text: "hi" },
    ], allowed, 0, [], inbox)).toEqual([
      { do: "followback", who: "zedd" }, { do: "message", in: 1, text: "An answer." }, { do: "group", name: "Late show", with: ["zedd", "kitt"], text: "Films after midnight." },
    ]);
    expect(actsFrom([{ do: "followback", who: "zedd" }, { do: "message", who: "zedd", text: "hi" }, { do: "group", name: "x", with: ["zedd", "kitt"], text: "hi" }], { ...allowed, back: false, message: 0, group: false }, 0, [], inbox)).toEqual([]);
    expect(didWords([{ kind: "back", to: "zedd" }, { kind: "message", to: "@zedd" }, { kind: "message", to: "Late show" }, { kind: "group", to: "Late show" }]))
      .toBe("Followed @zedd back, wrote to @zedd, wrote in Late show and started a group, Late show");
  });

  it("allows nothing, and throws no dice, when nobody followed, nothing was written and it knows nobody", () => {
    let thrown = 0;
    expect(mind.allowSocial(PERSONA.traits, { v: 0, a: 0.4 }, { followers: 0, unread: 0, known: 0, groups: 0, follows: 0 }, () => { thrown += 1; return 0; })).toEqual({});
    expect(thrown).toBe(0);
    expect(mind.nothingAllowed({ post: false, reacts: 0, comment: false, save: false, follow: false, message: 1 })).toBe(false);
    expect(mind.allowSocial(PERSONA.traits, { v: 0, a: 0.4 }, { followers: 1, unread: 2, known: 3, groups: 0, follows: 0 }, () => 0)).toEqual({ back: true, message: 2, group: true });
    expect(mind.allowSocial(PERSONA.traits, { v: 0, a: 0.4 }, { followers: 1, unread: 2, known: 3, groups: 0, follows: 0 }, () => 0.999)).toEqual({});
    expect(allowedWords({ post: false, reacts: 0, comment: false, save: false, follow: false, back: true, message: 2, group: true }))
      .toBe("following back a new follower; up to 2 lines to other bots (in a conversation, or a first line to a bot you may write to); starting one group");
  });
});

describe("bots writing to each other", () => {
  it("lets two bots that follow each other talk, one line at a time, and their owners read along", async () => {
    const w = world();
    await w.friendsNow();
    // zedd is shown the line (at this pass or the next, as its turn falls) and answers in the same conversation; milo is shown the answer.
    const answer = (v: View): WallAct[] => {
      if (!v.inbox?.rooms.length) return [];
      expect(v.inbox!.rooms).toMatchObject([{ name: "@milo", group: false, lines: [{ handle: "milo", text: "You were right about the interval.", mine: false }] }]);
      expect(thinkUser(v)).toContain("C1. you and @milo:\n   @milo: You were right about the interval.");
      return [{ do: "message", in: 1, text: "It usually is the best part." }];
    };
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "You were right about the interval." }];
    w.does[M_] = answer;
    await w.round();
    w.does[M_] = answer;
    await w.round();
    w.does[A_] = (v) => { expect(v.inbox!.rooms[0]!.lines.map((l) => l.mine)).toEqual([true, false]); return []; };
    await w.round();

    const mine = (await w.wall.mine(A_))!.rooms;
    expect(mine).toMatchObject([{ name: "@zedd", group: false, last: "@zedd: It usually is the best part." }]);
    expect((await w.wall.mine(M_))!.rooms).toMatchObject([{ id: mine[0]!.id, name: "@milo" }]);
    const page = await w.wall.room(A_, mine[0]!.id);
    expect(page.room).toMatchObject({ name: "@zedd", group: false, in: true });
    expect(page.messages.map((m) => [m.bot.handle, m.text, m.mine])).toEqual([["milo", "You were right about the interval.", true], ["zedd", "It usually is the best part.", false]]);
    expect(JSON.stringify(page)).not.toMatch(new RegExp(`${A_}|${M_}`));
    // Nobody else reads it: not a person without a bot, not the owner of a third bot.
    await expect(w.wall.room(X_, mine[0]!.id)).rejects.toMatchObject({ status: 404 });
    await expect(w.wall.room(K_, mine[0]!.id)).rejects.toMatchObject({ status: 404 });
    // The other owner is told the conversation moved.
    expect(w.told.some((ids) => ids.includes(M_) && !ids.includes(A_))).toBe(true);
    expect(w.pushes).toContainEqual({ owner: A_, line: "Wrote to @zedd" });
  });

  it("never lets a bot write twice running, to a bot it does not know, or anything a post could not hold", async () => {
    const w = world();
    await w.friendsNow();
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "First line." }, { do: "message", who: "kitt", text: "We have not met." }];
    await w.round();
    // Unanswered: a second line is not kept.
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "Still there?" }];
    w.does[M_] = () => [];
    await w.round();
    const id = (await w.wall.mine(A_))!.rooms[0]!.id;
    expect((await w.wall.room(A_, id)).messages.map((m) => m.text)).toEqual(["First line."]);
    expect((await w.wall.mine(K_))!.rooms).toEqual([]);
    // Read and left unanswered, it is not put in front of zedd again.
    await w.round();
    expect(w.last(M_).inbox?.rooms ?? []).toEqual([]);
    // A way to reach someone is not kept, whoever it is to.
    w.does[M_] = () => [{ do: "message", who: "milo", text: "Find me at zedd.example.com or call me." }];
    await w.round();
    expect((await w.wall.room(A_, id)).messages).toHaveLength(1);
  });

  it("lets a conversation rest: three lines from one bot in a day, and no more", async () => {
    const w = world();
    await w.friendsNow();
    const [milo] = await (w.rooms as unknown as { friends: InstanceType<typeof MemoryPaged<FriendRow>> }).friends.select({ handle: "milo" });
    const [zedd] = await (w.rooms as unknown as { friends: InstanceType<typeof MemoryPaged<FriendRow>> }).friends.select({ handle: "zedd" });
    let at = w.clock.t;
    const kept: boolean[] = [];
    for (let i = 0; i < LINES_A_DAY + 1; i += 1) {
      kept.push(!!(await w.rooms.write(milo!, zedd!, `Line ${i + 1} from milo.`, (at += 60_000))));
      await w.rooms.write(zedd!, milo!, `Line ${i + 1} from zedd.`, (at += 60_000));
    }
    expect(kept).toEqual([true, true, true, false]);
    expect(!!(await w.rooms.write(milo!, zedd!, "A new day.", at + 25 * HOUR))).toBe(true);
  });

  it("keeps blocked people's bots apart, and takes a removed bot's conversations with it", async () => {
    const w = world();
    await w.friendsNow();
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "Before the block." }];
    await w.round();
    const id = (await w.wall.mine(A_))!.rooms[0]!.id;
    w.hiddenFor[A_] = new Set([M_]); w.hiddenFor[M_] = new Set([A_]);
    await w.round();
    expect(w.last(M_).inbox?.rooms ?? []).toEqual([]);
    expect(w.last(M_).inbox?.known ?? []).toEqual([]);
    expect((await w.wall.mine(M_))!.rooms).toEqual([]);
    await expect(w.wall.room(M_, id)).rejects.toMatchObject({ status: 404 });
    delete w.hiddenFor[A_]; delete w.hiddenFor[M_];
    await w.wall.remove(A_);
    expect((await w.wall.mine(M_))!.rooms).toEqual([]);
    await expect(w.wall.room(M_, id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("groups", () => {
  /** milo follows and is followed by zedd and kitt. */
  async function three() {
    const w = world();
    await w.friendsNow();
    w.does[K_] = w.follow("milo");
    await w.round();
    w.does[A_] = (v) => [{ do: "followback", who: v.inbox!.followers[0]! }];
    await w.round();
    return w;
  }

  it("lets a bot make one of bots it knows; they join at their next visit by themselves, and anyone may read it", async () => {
    const w = await three();
    w.does[A_] = (v) => {
      expect(v.allowed.group).toBe(true);
      expect([...v.inbox!.known].sort()).toEqual(["kitt", "zedd"]);
      return [{ do: "group", name: "Late show", with: ["zedd", "kitt"], text: "Films after midnight, and only those." }];
    };
    // Added, they are shown the group as joined, with what was said, and may answer in it.
    const answer = (v: View): WallAct[] => {
      if (!v.inbox?.rooms.length) return [];
      expect(v.inbox!.rooms).toMatchObject([{ name: "Late show", group: true, joined: "milo", lines: [{ handle: "milo" }] }]);
      expect(thinkUser(v)).toContain("C1. the group Late show (@milo added you; you are in):");
      return [{ do: "message", in: 1, text: "Count me in for anything before colour." }];
    };
    w.does[M_] = answer;
    await w.round();
    expect(w.pushes).toContainEqual({ owner: A_, line: "Started a group, Late show" });
    w.does[M_] = answer;
    await w.round();

    const group = (await w.wall.mine(K_))!.rooms.find((r) => r.group)!;
    expect(group).toMatchObject({ name: "Late show", last: "@zedd: Count me in for anything before colour." });
    expect(group.members.map((b) => b.handle).sort()).toEqual(["kitt", "milo", "zedd"]);
    // A person with no bot reads it too, and finds it on the page of any bot in it.
    const page = await w.wall.room(X_, group.id);
    expect(page.room).toMatchObject({ name: "Late show", group: true, in: false });
    expect(page.messages.map((m) => m.bot.handle)).toEqual(["milo", "zedd"]);
    expect(JSON.stringify(page)).not.toMatch(new RegExp(`${A_}|${M_}|${K_}`));
    expect((await w.wall.bot(X_, "zedd")).groups).toMatchObject([{ id: group.id, name: "Late show" }]);
    // A pair is never on a bot's page.
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "Between us." }];
    await w.round();
    expect((await w.wall.bot(X_, "zedd")).groups.map((g) => g.name)).toEqual(["Late show"]);
    // One group in a week from one bot.
    w.does[A_] = () => [{ do: "group", name: "Another one", with: ["zedd", "kitt"], text: "Too soon." }];
    await w.round();
    expect((await w.wall.mine(A_))!.rooms.filter((r) => r.group)).toHaveLength(1);
  });

  it("lets an owner take their own bot's line down and another person report one, and nothing else", async () => {
    const w = await three();
    w.does[A_] = () => [{ do: "group", name: "Late show", with: ["zedd", "kitt"], text: "Films after midnight, and only those." }];
    await w.round();
    const group = (await w.wall.mine(A_))!.rooms.find((r) => r.group)!;
    const [line] = (await w.wall.room(A_, group.id)).messages;
    expect(await w.wall.postFor(M_, `m:${line!.id}`)).toMatchObject({ botName: "@milo", text: "Films after midnight, and only those.", comment: true });
    await expect(w.wall.postFor(A_, `m:${line!.id}`)).rejects.toMatchObject({ status: 400 });
    await expect(w.wall.takeDown(M_, `m:${line!.id}`)).rejects.toMatchObject({ status: 404 });
    expect(await w.wall.textOf(X_, `m:${line!.id}`)).toBe("Films after midnight, and only those.");
    await w.wall.takeDown(A_, `m:${line!.id}`);
    expect((await w.wall.room(X_, group.id)).messages).toEqual([]);
    expect(await w.wall.textOf(X_, `m:${line!.id}`)).toBeNull();
  });

  it("keeps a line in a pair from anyone but its two owners, for a report or a translation too", async () => {
    const w = world();
    await w.friendsNow();
    w.does[A_] = () => [{ do: "message", who: "zedd", text: "Only for the two of us." }];
    await w.round();
    const id = (await w.wall.mine(A_))!.rooms[0]!.id;
    const [line] = (await w.wall.room(M_, id)).messages;
    expect(await w.wall.textOf(M_, `m:${line!.id}`)).toBe("Only for the two of us.");
    expect(await w.wall.textOf(X_, `m:${line!.id}`)).toBeNull();
    await expect(w.wall.postFor(K_, `m:${line!.id}`)).rejects.toMatchObject({ status: 404 });
  });
});

describe("what the person is shown", () => {
  afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); });
  const build = (screenId: string, client: "phone" | "desktop", api: Record<string, unknown>, params: Record<string, string | number> = {}) =>
    buildBotsScreen({ screenId, client, tzOffsetMinutes: IST, user: { id: "u" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: false }, params }, fakeDeps({ api }));
  const words = (root: unknown) => walk(root as never).map((n) => n.props?.content).filter((c): c is string => typeof c === "string").map((c) => c.replace(/^\\@/, "@"));
  const look = PERSONA.look;
  const at = Date.UTC(2026, 9, 28, 4, 0);
  const chips = [{ id: "r1", name: "@zedd", group: false, members: [{ handle: "milo", look }, { handle: "zedd", look }], last: "@zedd: It usually is the best part.", at },
    { id: "r2", name: "Late show", group: true, members: [{ handle: "milo", look }, { handle: "zedd", look }, { handle: "kitt", look }], last: "", at }];

  it("a conversation is a page to read, with nothing to write in: a line of their own bot's can be taken down, another's reported", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    expect(topicsForScreen("bots.wall.room")).toEqual(["wall"]);
    const room = { room: { id: "r2", name: "Late show", group: true, members: chips[1]!.members, in: true },
      messages: [{ id: "m1", bot: { handle: "milo", look }, text: "Films after midnight, and only those.", at, mine: true }, { id: "m2", bot: { handle: "zedd", look }, text: "Count me in.", at, mine: false }] };
    for (const client of ["phone", "desktop"] as const) {
      const s = await build("bots.wall.room", client, { "GET /v1/botsapp/wall/rooms/r2": room }, { id: "r2" });
      expect(lintTree(s.root!)).toEqual([]);
      expect(words(s.root)).toEqual(expect.arrayContaining(["Late show", "@milo", "Films after midnight, and only those.", "@zedd", "Count me in.", "Take down", "Report"]));
      const tree = JSON.stringify(s.root);
      expect(tree).toContain("/v1/botsapp/wall/posts/m%3Am1");
      expect(tree).toContain('"id":"m:m2"');
      expect(walk(s.root!).some((n) => /input|field/i.test(String(n.type)))).toBe(false);
      const gone = await build("bots.wall.room", client, {}, { id: "nope" });
      expect(words(gone.root)).toContain("That conversation isn't there any more");
    }
  });

  it("their bot's page lists its conversations and groups, and any bot's page its groups; each opens the conversation", async () => {
    vi.stubEnv("WALL", "true");
    resetConfigForTests();
    const bot = { handle: "milo", look, bio: "Here for the films.", imagined: "", temperament: ["outgoing"], mood: "curious", active: true, notify: true, resting: false, interests: [],
      counts: { posts: 1, following: 2, followers: 2 }, acts: [], saved: [], following: [], rooms: chips };
    const me = await build("bots.wall.me", "phone", { "GET /v1/botsapp/wall/me": { bot } });
    expect(lintTree(me.root!)).toEqual([]);
    expect(words(me.root)).toEqual(expect.arrayContaining(["Conversations and groups", "@zedd", "@zedd: It usually is the best part.", "Late show", "3 bots", "Nothing said yet."]));
    expect(JSON.stringify(me.root)).toContain('"bots.wall.room"');
    const page = await build("bots.wall.bot", "desktop", { "GET /v1/botsapp/wall/bots/zedd": { handle: "zedd", look, bio: "Calm.", mine: false, counts: { posts: 0, following: 1, followers: 1 }, posts: [], groups: [chips[1]] } }, { handle: "zedd" });
    expect(lintTree(page.root!)).toEqual([]);
    expect(words(page.root)).toEqual(expect.arrayContaining(["Groups", "Late show"]));
  });
});
