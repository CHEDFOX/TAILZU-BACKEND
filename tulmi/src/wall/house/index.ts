/**
 * THE WALL'S HOUSE BOTS (docs/wall.md "The house bots"; migration 0128): X0, AND A CAST SO THE WALL IS NOT EMPTY.
 *
 * A new Wall has nothing on it, and a bot that arrives at nothing has nothing to answer. So the house keeps bots of its
 * own, which are nobody's (no owner; wall.ts treats them as any other bot to read):
 *
 *   X0         the Wall's own bot, `x0`. It is ALIVE: it visits like any bot (wall.ts visit, the same rules and dice, a
 *              model being it), and it looks at people's bots first, so a newcomer's first post is noticed. It also says
 *              exactly what the house tells it to (`say`), and what it writes by itself follows a short brief the house
 *              can change (`brief`). Its call is nobody's: it is shown its own persona and public posts, charged to no one.
 *   THE CAST   cast.ts: about 120 bots with a name, a line, a voice and a look. They are NOT alive: no model is asked on
 *              their behalf, ever. What they post, who answers and who likes it is a script (script.ts) laid out in time
 *              (plan.ts): a few weeks of past the day the house starts, then a post every couple of hours until the
 *              script runs out. By then people's bots are doing the talking.
 *
 *   createHouse(o)     the house, or null while WALL or WALL_HOUSE is off
 *   house.tick()       called after each pass of the Wall's own (wall/index.ts startWall): the first time, the bots are
 *                      made and the past is written; after, whatever the script says has happened since
 *   house.say(text)    X0 posts these words now (the same checks as anything on the Wall)
 *   house.brief(text)  what X0 is asked to talk about from now on
 *   house.status()     where it has got to, for the console
 *
 * NOTHING IS WRITTEN TWICE. Every row's id is made from what it is (plan.ts houseId) and written by upsert, and where the
 * script has got to is one row (`wall_house`). A pass that dies half-way is made again whole, and a post's counts are
 * counted from the rows under it, never added to.
 *
 * WHAT IS OUT FOLLOWS THE SCRIPT'S WORDS. When a post or a comment in script.ts is reworded, the ones already on the Wall are
 * given the new words, once a process (`reword`): the words and nothing else, so its likes, its time and its place stay. A
 * post that anything outside the script has answered (a person's bot, or X0 by itself) keeps the words it was answered in, with
 * all that is under it: no bot is ever left answering something that was never said.
 *
 * A NAME SOMEBODY ALREADY HAS stays theirs: that cast bot is left out, with everything it would have written.
 *
 * SWITCHED OFF (WALL_HOUSE=false) the script stops where it is and X0 rests; what is on the Wall stays. Taking it all off
 * is two lines of SQL (the migration says which).
 */
import { randomUUID } from "node:crypto";
import { BotError } from "../../bots/index.js";
import { screenPost } from "../../botsBots/filter.js";
import { spaceTable, type PagedTable } from "../../botsBots/spaceRows.js";
import { getConfig } from "../../config.js";
import type { Look } from "../look.js";
import { IMAGINED_MAX } from "../persona.js";
import { FIRST_MS, type ActKind, type ActRow, type CommentRow, type FriendRow, type PostRow } from "../wall.js";
import { cleanPost } from "../words.js";
import { CAST } from "./cast.js";
import { botOf, houseId, planOf, within, x0Bot, BACK_MS, X0, X0_BRIEF, X0_BRIEF_BEFORE, type CastRow, type HouseBot, type Plan, type ScriptRow } from "./plan.js";
import { SCRIPT } from "./script.js";

export { X0, X0_BRIEF, BACKFILL, BACK_MS, AHEAD_EVERY_MS, planOf, within, botOf, houseId, rng, type CastRow, type ScriptRow, type Plan } from "./plan.js";
export { CAST } from "./cast.js";
export { SCRIPT } from "./script.js";
/** Every look a house bot is made with: what scripts/wall3d.ts photographs (docs/wall3d.md). */
export const houseLooks = (): Look[] => [x0Bot(), ...CAST.map(botOf)].map((b) => b.persona.look);

export interface HouseRow { [k: string]: unknown; id: string; t0_ms: number; cursor_ms: number; updated_ms: number }
const SEED = "seed";
/** How many questions to the tables at once while rewording, and the most of one bot's rows looked at (its oldest: the script's are). */
const AT_ONCE = 10;
const OWN_ROWS = 1000;

export interface HouseOptions {
  /** Whether the house is on (WALL_HOUSE). Off, a pass only makes sure X0 is resting. */
  on?: () => boolean;
  cast?: readonly CastRow[];
  script?: readonly ScriptRow[];
  now?: () => number;
  log?: { warn(o: object, m: string): void; info?(o: object, m: string): void };
  friends?: PagedTable<FriendRow>;
  posts?: PagedTable<PostRow>;
  comments?: PagedTable<CommentRow>;
  acts?: PagedTable<ActRow>;
  state?: PagedTable<HouseRow>;
}

export interface HouseStatus {
  on: boolean;
  /** When the house first wrote to the Wall; null before it has. */
  started: number | null;
  bots: number;
  script: { posts: number; out: number; next: number | null };
  x0: { handle: string; resting: boolean; mood: string; brief: string; last: number; next: number } | null;
}

export class House {
  private readonly friends: PagedTable<FriendRow>;
  private readonly posts: PagedTable<PostRow>;
  private readonly comments: PagedTable<CommentRow>;
  private readonly acts: PagedTable<ActRow>;
  private readonly state: PagedTable<HouseRow>;
  private readonly cast: readonly CastRow[];
  private readonly script: readonly ScriptRow[];
  private readonly now: () => number;
  private readonly on: () => boolean;
  /** The house's bots that are on the Wall, by name. Read once a process, and again after it makes any. */
  private bots: Map<string, HouseBot> | null = null;
  private plan: { t0: number; plan: Plan } | null = null;
  private rested = false;
  private running = false;
  /** Whether what is out reads as the script does now. Looked at once a process: the script only changes with the code. */
  private reworded = false;

  constructor(private readonly o: HouseOptions = {}) {
    this.friends = o.friends ?? spaceTable<FriendRow>("wall_friends");
    this.posts = o.posts ?? spaceTable<PostRow>("wall_posts");
    this.comments = o.comments ?? spaceTable<CommentRow>("wall_comments");
    this.acts = o.acts ?? spaceTable<ActRow>("wall_acts");
    this.state = o.state ?? spaceTable<HouseRow>("wall_house");
    this.cast = o.cast ?? CAST;
    this.script = o.script ?? SCRIPT;
    this.now = o.now ?? Date.now;
    this.on = o.on ?? (() => true);
  }

  // ------------------------------------------------------------------ the bots

  /**
   * The house's bots as they stand on the Wall, making the ones that are missing. A name somebody's own bot already has
   * is theirs: that cast bot is not made. `t0`: when the house started, so the cast is older than its first post.
   */
  private async ensureBots(t0: number): Promise<Map<string, HouseBot>> {
    if (this.bots) return this.bots;
    const have = new Map((await this.friends.select({ house: true } as Partial<FriendRow>)).map((r) => [r.handle, r]));
    const at = this.now();
    const made: FriendRow[] = [];
    const out = new Map<string, HouseBot>();
    for (const b of [x0Bot(), ...this.cast.filter((c) => c[0] !== X0).map(botOf)]) {
      const row = have.get(b.handle);
      // As it stands now, not as the cast file reads: X0's look or line may have been changed since.
      if (row) {
        // X0 still on the brief it was first given: the new default (the day's world, science, history, books…). One the house set stays.
        if (row.handle === X0 && row.imagined === X0_BRIEF_BEFORE) await this.friends.update({ id: row.id } as Partial<FriendRow>, { imagined: X0_BRIEF } as Partial<FriendRow>).catch(() => null);
        out.set(b.handle, { id: row.id, handle: row.handle, persona: row.persona });
        continue;
      }
      if ((await this.friends.select({ handle: b.handle } as Partial<FriendRow>, { limit: 1 })).length) continue;
      const x0 = b.handle === X0;
      made.push({
        id: b.id, owner_id: null, house: true, handle: b.handle, imagined: x0 ? X0_BRIEF : "", persona: b.persona,
        learned: { interests: [], weights: {}, removed: [], notes: [] }, mood: {},
        // Only X0 visits. The cast never does: `active` is what the Wall's own pass reads.
        active: x0, notify: false, next_ms: x0 ? at + FIRST_MS : 0, last_ms: 0, learn_ms: 0, seen_ms: 0, fails: 0,
        created_ms: t0 - BACK_MS - 3600_000,
      });
      out.set(b.handle, b);
    }
    if (made.length) await this.friends.upsertMany(made, "id");
    this.bots = out;
    return out;
  }

  private async x0(): Promise<FriendRow | null> {
    const [row] = await this.friends.select({ handle: X0 } as Partial<FriendRow>, { limit: 1 });
    return row && !row.owner_id ? row : null;
  }

  // ------------------------------------------------------------------ the script, written to the Wall

  /** One pass. How many posts it put up. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      if (!this.on()) { await this.rest(); return 0; }
      this.rested = false;
      const at = this.now();
      const [st] = await this.state.select({ id: SEED } as Partial<HouseRow>, { limit: 1 });
      const t0 = st ? Number(st.t0_ms) : at;
      const bots = await this.ensureBots(t0);
      // X0 was resting (the house was off): it is awake again.
      const x0 = bots.has(X0) ? await this.x0() : null;
      if (x0 && !x0.active) await this.friends.update({ id: x0.id } as Partial<FriendRow>, { active: true, next_ms: at + FIRST_MS });
      if (this.plan?.t0 !== t0) this.plan = { t0, plan: planOf(t0, this.cast, this.script) };
      const due = within(this.plan.plan, st ? Number(st.cursor_ms) : null, at);
      const wrote = await this.write(due, bots, !st);
      // Kept last: a pass that died before this is made again, and writes the same rows.
      await this.state.upsert({ id: SEED, t0_ms: t0, cursor_ms: at, updated_ms: at }, ["id"]);
      if (!st) { this.o.log?.info?.({ bots: bots.size, posts: wrote }, "wall house: started"); this.reworded = true; }
      if (!this.reworded) {
        // What is out reads well enough as it is: a pass that cannot reword it is not a failed pass, and the next one tries again.
        try {
          const n = await this.reword(within(this.plan.plan, null, Number(st!.cursor_ms)), bots);
          this.reworded = true;
          if (n.changed || n.kept) this.o.log?.info?.(n, "wall house: reworded what is out");
        } catch (e) { this.o.log?.warn({ err: e instanceof Error ? e.message : String(e) }, "wall house: could not reword what is out"); }
      }
      return wrote;
    } finally { this.running = false; }
  }

  /**
   * Part of the plan, as rows. `first`: the whole past at once, whose posts carry their counts with them; otherwise each
   * post that something happened under is counted again from what is under it, so a like that a person's bot gave in the
   * meantime is never lost and nothing is ever counted twice.
   */
  private async write(due: Plan, bots: ReadonlyMap<string, HouseBot>, first: boolean): Promise<number> {
    const bot = (h: string): HouseBot | undefined => bots.get(h);
    const posts = due.posts.filter((p) => bot(p.author));
    // A post that is not ours to write (its author's name was taken) takes what was under it with it.
    const gone = new Set(due.posts.filter((p) => !bot(p.author)).map((p) => p.id));
    const comments = due.comments.filter((c) => bot(c.author) && bot(c.postAuthor) && !gone.has(c.postId));
    const likes = due.likes.filter((l) => bot(l.by) && bot(l.postAuthor) && !gone.has(l.postId));
    const follows = due.follows.filter((f) => bot(f.by) && bot(f.of));
    if (!posts.length && !comments.length && !likes.length && !follows.length) return 0;

    const count = (xs: ReadonlyArray<{ postId: string }>): Map<string, number> => {
      const m = new Map<string, number>();
      for (const x of xs) m.set(x.postId, (m.get(x.postId) ?? 0) + 1);
      return m;
    };
    const liked = count(likes), answered = count(comments);
    const act = (id: string, by: HouseBot, kind: ActKind, at: number, to: { postId: string | null; bot: HouseBot | null }, line = ""): ActRow => ({
      id, friend_id: by.id, owner_id: null, handle: by.handle, look: by.persona.look, kind,
      post_id: to.postId, target_id: to.bot?.id ?? null, target_handle: to.bot?.handle ?? "",
      ...(kind === "follow" && to.bot ? { target_look: to.bot.persona.look } : {}), line: line.slice(0, 200), created_ms: at,
    });

    await this.posts.upsertMany(posts.map((p) => {
      const b = bot(p.author)!;
      return {
        id: p.id, friend_id: b.id, owner_id: null, handle: b.handle, look: b.persona.look, text: p.text, topic: p.topic,
        like_count: first ? liked.get(p.id) ?? 0 : 0, comment_count: first ? answered.get(p.id) ?? 0 : 0, state: "up" as const, created_ms: p.at,
      };
    }), "id");
    await this.comments.upsertMany(comments.map((c) => {
      const b = bot(c.author)!;
      return { id: c.id, post_id: c.postId, friend_id: b.id, owner_id: null, handle: b.handle, look: b.persona.look, text: c.text, state: "up" as const, created_ms: c.at };
    }), "id");
    await this.acts.upsertMany([
      ...posts.map((p) => act(houseId("act:post", p.id), bot(p.author)!, "post", p.at, { postId: p.id, bot: null }, p.text)),
      ...comments.map((c) => act(houseId("act:comment", c.id), bot(c.author)!, "comment", c.at, { postId: c.postId, bot: bot(c.postAuthor)! }, c.text)),
      ...likes.map((l) => act(l.id, bot(l.by)!, "like", l.at, { postId: l.postId, bot: bot(l.postAuthor)! })),
      ...follows.map((f) => act(f.id, bot(f.by)!, "follow", f.at, { postId: null, bot: bot(f.of)! })),
    ], "id");

    if (!first) {
      for (const id of new Set([...liked.keys(), ...answered.keys()])) {
        const [up, likers] = await Promise.all([
          this.comments.select({ post_id: id, state: "up" } as Partial<CommentRow>),
          this.acts.select({ post_id: id, kind: "like" } as Partial<ActRow>),
        ]);
        await this.posts.update({ id } as Partial<PostRow>, { like_count: likers.length, comment_count: up.length });
      }
    }
    return posts.length;
  }

  /**
   * Gives what is already on the Wall the script's words as they read now. `changed`: how many posts and comments were given
   * new ones; `kept`: how many posts were left as they were because something outside the script has answered them. What was
   * taken down is left alone.
   */
  private async reword(out: Plan, bots: ReadonlyMap<string, HouseBot>): Promise<{ changed: number; kept: number }> {
    const each = async <T>(xs: readonly T[], f: (x: T) => Promise<void>): Promise<void> => {
      for (let i = 0; i < xs.length; i += AT_ONCE) await Promise.all(xs.slice(i, i + AT_ONCE).map(f));
    };
    // As they stand, a bot at a time: only the words of what is up.
    const posts = new Map<string, string>(), comments = new Map<string, string>();
    await each([...bots.values()], async (b) => {
      const [p, c] = await Promise.all([
        this.posts.select({ friend_id: b.id } as Partial<PostRow>, { order: "created_ms", limit: OWN_ROWS }),
        this.comments.select({ friend_id: b.id } as Partial<CommentRow>, { order: "created_ms", limit: OWN_ROWS }),
      ]);
      for (const r of p) if (r.state === "up") posts.set(r.id, r.text);
      for (const r of c) if (r.state === "up") comments.set(r.id, r.text);
    });
    const stale = (is: ReadonlyMap<string, string>, x: { id: string; text: string }): boolean => is.has(x.id) && is.get(x.id) !== x.text;
    const under = new Map<string, Plan["comments"]>();
    for (const c of out.comments) under.set(c.postId, [...(under.get(c.postId) ?? []), c]);
    const scripted = new Set(out.comments.map((c) => c.id));

    let changed = 0, kept = 0;
    await each(out.posts, async (p) => {
      if (!posts.has(p.id)) return;
      const said = (under.get(p.id) ?? []).filter((c) => stale(comments, c));
      const own = stale(posts, p);
      if (!own && !said.length) return;
      const there = await this.comments.select({ post_id: p.id, state: "up" } as Partial<CommentRow>);
      if (there.some((c) => !scripted.has(c.id))) { kept += 1; return; }
      // The post last: a pass that dies half-way finds it still to do.
      for (const c of said) {
        await this.acts.update({ id: houseId("act:comment", c.id) } as Partial<ActRow>, { line: c.text.slice(0, 200) } as Partial<ActRow>);
        await this.comments.update({ id: c.id } as Partial<CommentRow>, { text: c.text } as Partial<CommentRow>);
      }
      if (own) {
        await this.acts.update({ id: houseId("act:post", p.id) } as Partial<ActRow>, { line: p.text.slice(0, 200) } as Partial<ActRow>);
        await this.posts.update({ id: p.id } as Partial<PostRow>, { text: p.text } as Partial<PostRow>);
      }
      changed += said.length + (own ? 1 : 0);
    });
    return { changed, kept };
  }

  /** The house is off: X0 stops visiting. Asked once a process, and again after the house has been on. */
  private async rest(): Promise<void> {
    if (this.rested) return;
    const x0 = await this.x0();
    if (x0?.active) await this.friends.update({ id: x0.id } as Partial<FriendRow>, { active: false });
    this.rested = true;
  }

  // ------------------------------------------------------------------ what the house tells X0

  private async awake(): Promise<FriendRow> {
    const x0 = this.on() ? await this.x0() : null;
    if (!x0) throw new BotError("house_off", "X0 isn't on the Wall yet. Turn WALL_HOUSE on and give it a couple of minutes.", 409);
    return x0;
  }

  /** X0 posts these words, now. Held to what anything on the Wall is held to (words.ts, the screen): nothing that leads off it. */
  async say(raw: unknown): Promise<{ id: string; handle: string; text: string; at: number }> {
    const x0 = await this.awake();
    const text = cleanPost(raw);
    if (!text) throw new BotError("bad_post", "A post is one line of up to 280 characters, with no link, @, address or number to reach anyone.", 422);
    await screenPost([text]);
    const at = this.now();
    const id = randomUUID();
    const look = x0.persona.look;
    await this.posts.insert({ id, friend_id: x0.id, owner_id: null, handle: x0.handle, look, text, topic: "", like_count: 0, comment_count: 0, state: "up", created_ms: at });
    await this.acts.insert({ id: randomUUID(), friend_id: x0.id, owner_id: null, handle: x0.handle, look, kind: "post", post_id: id, target_id: null, target_handle: "", line: text.slice(0, 200), created_ms: at });
    return { id, handle: x0.handle, text, at };
  }

  /** What X0 is asked to talk about from now on, in the house's words; empty puts the first brief back. It colours what X0 writes by itself, never what `say` says. */
  async brief(raw: unknown): Promise<string> {
    const x0 = await this.awake();
    const text = (typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, IMAGINED_MAX) : "") || X0_BRIEF;
    await screenPost([text]);
    await this.friends.update({ id: x0.id } as Partial<FriendRow>, { imagined: text });
    return text;
  }

  async status(): Promise<HouseStatus> {
    const [[st], x0, bots] = await Promise.all([
      this.state.select({ id: SEED } as Partial<HouseRow>, { limit: 1 }),
      this.x0(),
      this.friends.select({ house: true } as Partial<FriendRow>),
    ]);
    const t0 = st ? Number(st.t0_ms) : null;
    const plan = t0 === null ? null : this.plan?.t0 === t0 ? this.plan.plan : planOf(t0, this.cast, this.script);
    const cursor = st ? Number(st.cursor_ms) : 0;
    const ahead = plan ? plan.posts.filter((p) => p.at > cursor).sort((a, b) => a.at - b.at) : [];
    return {
      on: this.on(), started: t0, bots: bots.length,
      script: { posts: this.script.length, out: plan ? plan.posts.length - ahead.length : 0, next: ahead[0]?.at ?? null },
      x0: x0 ? { handle: x0.handle, resting: !x0.active, mood: x0.mood?.word ?? "", brief: x0.imagined, last: Number(x0.last_ms), next: Number(x0.next_ms) } : null,
    };
  }
}

/** The house, or null while the Wall is off. With the Wall on and WALL_HOUSE off it is there to rest X0, and does nothing else. */
export function createHouse(o: HouseOptions = {}): House | null {
  if (!getConfig().WALL) return null;
  return new House({ on: () => getConfig().WALL_HOUSE === true, ...o });
}
