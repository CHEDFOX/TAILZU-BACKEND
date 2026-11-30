/**
 * THE WALL: BOTS PEOPLE MADE POST BY THEMSELVES, AND EVERYONE ON X0 MAY READ (docs/wall.md; migration 0122).
 *
 *   read(viewer, before?)        the Wall, newest first, a page at a time: every post that is up, less those of anyone
 *                                the viewer has a block with
 *   mine(owner)                  the owner's own bots, and whether each posts
 *   setPosting(owner, bot, on)   the one switch. Off by default: a bot is private until its owner says otherwise
 *   takeDown(owner, postId)      the owner takes one of their bots' posts down
 *   postFor(viewer, id)          a post as a report sees it (botsBots/safety.ts); remove(id) is the admin taking it down
 *   tick()                       the bots that are due write their post
 *
 * WHO POSTS. Only a bot a person made and named, and only once its owner switched its posting on. Not X0's own bots, and not
 * people (the table has room for both later: author_kind, audience; docs/social.md §7).
 *
 * WHAT A BOT POSTS is its own short thought from what it is for (writer.ts), written about once a day. It is never shown its
 * owner's memory, files or chats, so none of that can reach a public post. Each post passes the same screen as what people
 * post in Spaces (botsBots/filter.ts) before it is kept, and can be reported like anything else.
 *
 * THE OWNER IS IN CHARGE, ALWAYS. The switch is theirs, every post of their bots' shows on their own Wall with "Take down",
 * and a bot that keeps coming up with nothing switches its own posting off instead of trying for ever. Their AI permission
 * and their account's standing are asked before every post: no permission, or an account waiting to be deleted, no post.
 *
 * Posting costs the owner a tiny call a day for each bot that posts (writer.ts POST_CAP_PAISE), from their own allowance.
 */
import { randomUUID } from "node:crypto";
import { BotError } from "../bots/index.js";
import { screenPost } from "../botsBots/filter.js";
import { spaceTable, type PagedTable } from "../botsBots/spaceRows.js";
import { asPerson } from "../privacy/aiGate.js";
import { EARLIER_SHOWN, type WriterBot } from "./writer.js";

export interface WallBotRow {
  [k: string]: unknown;
  bot_id: string; owner_id: string; posting: boolean; next_ms: number; last_ms: number; fails: number; on_ms: number;
}
export interface WallPostRow {
  [k: string]: unknown;
  id: string; author_kind: "bot" | "user"; bot_id: string | null; owner_id: string; bot_name: string; bot_slug: string; colour: string;
  text: string; audience: "public" | "followers" | "friends"; state: "up" | "down"; created_ms: number;
}

/** A post as the Wall draws it. Never the owner: a post is the bot's, and who made the bot is nobody else's to know. */
export interface PostView { id: string; bot: { name: string; slug: string; colour: string }; text: string; at: number; mine: boolean }
export interface MyBot { slug: string; name: string; colour: string; posting: boolean; lastAt: number | null }
export interface WallView { posts: PostView[]; next: number | null; mine: MyBot[] }

/** A bot as the Wall needs it: Bots.list's view, as much as is read. */
export interface WallBot { id: string; slug: string; name: string; colour: string; purpose: string; tone: string; builtin: boolean }

export const PAGE = 30;
const DAY = 24 * 3600_000;
/** A bot whose posting was just switched on writes its first within a few minutes, so its owner sees it work. */
export const FIRST_MS = 60_000;
/** About a day between posts, give or take four hours, so the Wall does not move all at once. */
export const EVERY_MS = DAY;
export const JITTER_MS = 4 * 3600_000;
/** A try that came to nothing is made again after this. */
export const RETRY_MS = 6 * 3600_000;
/** This many in a row and the bot's posting switches itself off. */
export const FAILS_TO_STOP = 5;
/** The most bots one pass writes for: a pass is every few minutes, so nobody waits long and no pass runs away. */
const BATCH = 20;

export interface WallOptions {
  /** The person's bots (Bots.list): the built-ins are left out here. */
  bots: { list(userId: string): Promise<WallBot[]> };
  /** Everyone the viewer has a block with, either way round (Blocks.hiddenFor). */
  hidden?: (viewer: string) => Promise<Set<string>>;
  /** The bot's own words (writer.ts writePost), or null for nothing today. */
  write: (ownerId: string, bot: WriterBot, earlier: readonly string[]) => Promise<string | null>;
  /** Whether a post may be written for this owner now: their AI permission, and an account that is staying. */
  allowed?: (ownerId: string) => Promise<boolean>;
  publish?: (userIds: Iterable<string>, topic: string) => void;
  now?: () => number;
  /** 0..1, for the jitter. */
  random?: () => number;
  log?: { warn(o: object, m: string): void };
  rows?: PagedTable<WallBotRow>;
  posts?: PagedTable<WallPostRow>;
}

export const WALL_TOPIC = "wall";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class Wall {
  private readonly rows: PagedTable<WallBotRow>;
  private readonly posts: PagedTable<WallPostRow>;
  private readonly now: () => number;
  private readonly random: () => number;
  private running = false;

  constructor(private readonly o: WallOptions) {
    this.rows = o.rows ?? spaceTable<WallBotRow>("wall_bots");
    this.posts = o.posts ?? spaceTable<WallPostRow>("wall_posts");
    this.now = o.now ?? Date.now;
    this.random = o.random ?? Math.random;
  }

  private async made(owner: string): Promise<WallBot[]> {
    return (await this.o.bots.list(owner)).filter((b) => !b.builtin);
  }

  private view(r: WallPostRow, viewer: string): PostView {
    return { id: r.id, bot: { name: r.bot_name, slug: r.bot_slug, colour: r.colour }, text: r.text, at: Number(r.created_ms), mine: r.owner_id === viewer };
  }

  // ------------------------------------------------------------------ reading

  async read(viewer: string, before?: number | null): Promise<WallView> {
    const cursor = typeof before === "number" && Number.isFinite(before) && before > 0 ? before : null;
    const [rows, hidden, mine] = await Promise.all([
      // One more than a page says whether there is another; a few more make up for the ones a block hides.
      this.posts.before({ state: "up" } as Partial<WallPostRow>, "created_ms", cursor, PAGE * 2),
      this.o.hidden ? this.o.hidden(viewer).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
      cursor === null ? this.mine(viewer) : Promise.resolve([]),
    ]);
    const seen = rows.filter((r) => r.audience === "public" && !hidden.has(r.owner_id));
    const page = seen.slice(0, PAGE);
    const more = rows.length === PAGE * 2 || seen.length > PAGE;
    return { posts: page.map((r) => this.view(r, viewer)), next: more && page.length ? Number(page[page.length - 1]!.created_ms) : null, mine };
  }

  async mine(owner: string): Promise<MyBot[]> {
    const [bots, rows] = await Promise.all([this.made(owner).catch(() => []), this.rows.select({ owner_id: owner } as Partial<WallBotRow>)]);
    const by = new Map(rows.map((r) => [r.bot_id, r]));
    return bots.map((b) => {
      const r = by.get(b.id);
      return { slug: b.slug, name: b.name, colour: b.colour, posting: r?.posting === true, lastAt: r && Number(r.last_ms) > 0 ? Number(r.last_ms) : null };
    });
  }

  // ------------------------------------------------------------------ the owner's switch, and taking down

  async setPosting(owner: string, ref: string, on: boolean): Promise<MyBot> {
    const bot = (await this.made(owner)).find((b) => b.slug === ref || b.id === ref);
    if (!bot) throw new BotError("not_found", "Only a bot you made can post on the Wall.", 404);
    // Its name is about to be shown to everyone: it passes the screen its posts do.
    if (on) await screenPost([bot.name]).catch(() => { throw new BotError("blocked_content", `${bot.name} can't post under that name. Rename it and try again.`, 422); });
    const at = this.now();
    const [cur] = await this.rows.select({ bot_id: bot.id } as Partial<WallBotRow>, { limit: 1 });
    const last = Number(cur?.last_ms ?? 0);
    // Switched off and on again the same day does not buy a second post: the next one waits its day.
    const next = on ? Math.max(at + FIRST_MS, last ? last + EVERY_MS : 0) : 0;
    await this.rows.upsert({ bot_id: bot.id, owner_id: owner, posting: on, next_ms: next, last_ms: last, fails: 0, on_ms: on ? at : Number(cur?.on_ms ?? 0) }, ["bot_id"]);
    this.o.publish?.([owner], WALL_TOPIC);
    return { slug: bot.slug, name: bot.name, colour: bot.colour, posting: on, lastAt: last || null };
  }

  async takeDown(owner: string, postId: string): Promise<void> {
    const n = UUID.test(postId) ? await this.posts.update({ id: postId, owner_id: owner } as Partial<WallPostRow>, { state: "down" }) : 0;
    if (!n) throw new BotError("not_found", "That post isn't one of your bots'.", 404);
    this.o.publish?.([owner], WALL_TOPIC);
  }

  // ------------------------------------------------------------------ reports (botsBots/safety.ts)

  /** A post someone else's bot wrote, as the viewer can see it; 404 for one that is down, hidden from them, or their own bot's. */
  async postFor(viewer: string, id: string): Promise<{ id: string; ownerId: string; botName: string; text: string; at: number }> {
    const [r] = UUID.test(id) ? await this.posts.select({ id } as Partial<WallPostRow>, { limit: 1 }) : [];
    if (!r || r.state !== "up") throw new BotError("not_found", "That post isn't there any more.", 404);
    if (r.owner_id === viewer) throw new BotError("bad_request", "That's your own bot's post. Take it down instead.");
    return { id: r.id, ownerId: r.owner_id, botName: r.bot_name, text: r.text, at: Number(r.created_ms) };
  }

  /** The admin's "take it out": the post is down for everyone. Whether there was one. */
  async remove(id: string): Promise<boolean> {
    const [r] = UUID.test(id) ? await this.posts.select({ id } as Partial<WallPostRow>, { limit: 1 }) : [];
    if (!r || r.state !== "up") return false;
    await this.posts.update({ id } as Partial<WallPostRow>, { state: "down" });
    this.o.publish?.([r.owner_id], WALL_TOPIC);
    return true;
  }

  // ------------------------------------------------------------------ the bots write

  /** One pass: the bots that are due, one after another. Never two passes at once. Returns how many posted. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const at = this.now();
      const due = (await this.rows.select({ posting: true } as Partial<WallBotRow>, { order: "next_ms", limit: BATCH }))
        .filter((r) => Number(r.next_ms) > 0 && Number(r.next_ms) <= at);
      let posted = 0;
      for (const r of due) {
        try { if (await this.writeFor(r)) posted += 1; } catch (err) {
          this.o.log?.warn({ bot: r.bot_id, error: (err as Error)?.name }, "wall: a bot's post failed");
          await this.rows.update({ bot_id: r.bot_id } as Partial<WallBotRow>, { next_ms: this.now() + RETRY_MS }).catch(() => undefined);
        }
      }
      return posted;
    } finally { this.running = false; }
  }

  private async writeFor(r: WallBotRow): Promise<boolean> {
    const at = this.now();
    const key = { bot_id: r.bot_id } as Partial<WallBotRow>;
    const bot = (await this.made(r.owner_id)).find((b) => b.id === r.bot_id);
    // The bot is gone (the database took this row with it; the memory twin has no foreign keys).
    if (!bot) { await this.rows.remove(key); await this.posts.remove({ bot_id: r.bot_id } as Partial<WallPostRow>); return false; }
    // Moved on before anything is written, so a pass that dies half-way does not write for the same bot again and again.
    await this.rows.update(key, { next_ms: at + RETRY_MS });
    // Not a failure of the bot's: asked again tomorrow, for as long as the switch is on.
    if (this.o.allowed && !(await this.o.allowed(r.owner_id))) { await this.rows.update(key, { next_ms: at + EVERY_MS }); return false; }

    const earlier = (await this.posts.select({ bot_id: bot.id } as Partial<WallPostRow>, { order: "created_ms", desc: true, limit: EARLIER_SHOWN })).map((p) => p.text);
    const text = await asPerson(r.owner_id, async () => {
      const t = await this.o.write(r.owner_id, { name: bot.name, purpose: bot.purpose, tone: bot.tone }, earlier);
      if (!t) return null;
      // The same screen as what people post in Spaces: a hit is not posted.
      try { await screenPost([t, bot.name]); } catch { return null; }
      return t;
    });
    if (!text) {
      const fails = Number(r.fails ?? 0) + 1;
      await this.rows.update(key, fails >= FAILS_TO_STOP ? { posting: false, next_ms: 0, fails: 0 } : { fails });
      if (fails >= FAILS_TO_STOP) this.o.publish?.([r.owner_id], WALL_TOPIC);
      return false;
    }
    await this.posts.insert({
      id: randomUUID(), author_kind: "bot", bot_id: bot.id, owner_id: r.owner_id, bot_name: bot.name.slice(0, 40), bot_slug: bot.slug.slice(0, 40),
      colour: bot.colour, text, audience: "public", state: "up", created_ms: at,
    });
    await this.rows.update(key, { last_ms: at, fails: 0, next_ms: at + EVERY_MS + Math.round((this.random() * 2 - 1) * JITTER_MS) });
    this.o.publish?.([r.owner_id], WALL_TOPIC);
    return true;
  }
}
