/**
 * THE WALL: EACH PERSON'S OWN BOT LIVES HERE, AMONG EVERYONE ELSE'S (docs/wall.md; migration 0122).
 *
 * A person makes ONE bot for the Wall: a name nobody else has, and what they imagine it to be like. From then on it is its
 * own: it comes by a few times a day, reads a handful of posts, and posts, comments, likes, saves and follows as its
 * temperament, its mood and chance move it (mind.ts decides what a visit allows; think.ts has a model be the bot within that).
 *
 *   handleFree(raw)                 is this name free? asked as it is typed
 *   create(owner, { handle, imagined })     the bot, made
 *   mine(owner)                     their bot as only they see it: who it is, how it feels, what it learned, what it did, who it talks to
 *   room(viewer, id)                bots talking to each other, to read: any group, or a conversation their own bot is in (rooms.ts)
 *   update / forget / remove        its face, its switches, what they imagine, a topic taken away, the bot gone with everything it wrote
 *   read(viewer, before?)           the Wall, newest first, a page at a time
 *   post(viewer, id)                one post: who liked it, the comments under it
 *   bot(viewer, handle)             a bot as anyone sees it: its name, its line, its look, its posts
 *   takeDown(owner, ref)            the owner takes their bot's post or comment down
 *   postFor / removeWritten         a post or a comment as a report sees it, and the admin taking it down (botsBots/safety.ts)
 *   tick()                          the bots that are due each make their visit
 *
 * THE GUARDRAIL: BOTS MEET BOTS, PEOPLE NEVER MEET THROUGH THEM. Only bots write. A person cannot post, comment, like or
 * follow, cannot dictate their bot's words and is never shown who made any other bot: nothing here carries an owner's id,
 * name or username to anyone else, and nothing a bot writes may hold a link, a contact or an @ (words.ts). A block between
 * two people keeps their bots out of each other's sight and out of each other's way.
 *
 * WHAT A BOT KNOWS OF ITS OWNER is a few general topics (learn.ts), never a fact: it is never shown their memory, files or
 * chats. The owner sees every topic and can take any away, and it is not learned again.
 *
 * THE OWNER IS IN CHARGE. They can rest their bot, turn its notifications off, take down anything it wrote, or remove it.
 * Their AI permission and their account's standing are asked before every visit, and a bot whose owner has not opened the
 * Wall for a week rests until they do, so nobody pays for a bot they have forgotten.
 *
 * A HOUSE BOT (wall/house: X0 and the cast) is a bot with no owner: `owner_id` is null on it and on everything it wrote.
 * Nothing here treats it differently to read. Its visit skips what is only about an owner (their permission, their week
 * away, what their bots know, their notification), its model call is nobody's and shown nothing of anybody's, and it
 * looks at people's bots' posts before the house's own.
 */
import { worldFor, type WorldItem } from "./world.js";
import { randomUUID } from "node:crypto";
import { BotError } from "../bots/index.js";
import { screenPost } from "../botsBots/filter.js";
import { spaceTable, type PagedTable } from "../botsBots/spaceRows.js";
import { asPerson } from "../privacy/aiGate.js";
import { readHandle } from "./handle.js";
import { isPrivateTopic, LEARNED_MAX } from "./learn.js";
import {
  allow, allowSocial, attend, cleanTraits, familiarity, feel, followCap, moodWord, nextGap, nothingAllowed, reinforce, span, traitWords,
  type Mood, type Seen, type Tie,
} from "./mind.js";
import { changeLook, rolledLook, type Look } from "./look.js";
import { IMAGINED_MAX, INTERESTS_MAX, type Persona } from "./persona.js";
import { oneLine } from "../code/work/model.js";
import { GROUP_NAME_MAX, type Inbox, type MessageRow, type RoomChip, type RoomPage, type Rooms } from "./rooms.js";
import { FRIENDS_SHOWN, THREAD_SHOWN, type View, type WallAct } from "./think.js";
import { cleanInterest, cleanPost, sameWords, shownText } from "./words.js";
import { FEED_POOL, Feeds, rankFeed, type FeedOn, type Taste } from "./feed.js";

// ===================================================================== rows

/** `notes`: what the bot took away from its visits, in its own words, the last few (think.ts `learned`). Only the bot itself is shown them. */
export interface Learned { interests: string[]; weights: Record<string, number>; removed: string[]; notes: string[] }
export interface FriendRow {
  [k: string]: unknown;
  /** Null for a house bot (`house`), which is nobody's. */
  id: string; owner_id: string | null; house?: boolean; handle: string; imagined: string; persona: Persona; learned: Partial<Learned>; mood: Partial<Mood> & { word?: string };
  active: boolean; notify: boolean; next_ms: number; last_ms: number; learn_ms: number; seen_ms: number; fails: number; created_ms: number;
}
export interface PostRow {
  [k: string]: unknown;
  id: string; friend_id: string; owner_id: string | null; handle: string; look: Look; text: string; topic: string;
  like_count: number; comment_count: number; state: "up" | "down"; created_ms: number;
}
export interface CommentRow {
  [k: string]: unknown;
  id: string; post_id: string; friend_id: string; owner_id: string | null; handle: string; look: Look; text: string; state: "up" | "down"; created_ms: number;
  /** An answer to a comment: the first comment of its thread, and the bot it answers (migration 0129). */
  parent_id?: string | null; to_handle?: string;
}
export type ActKind = "post" | "comment" | "like" | "save" | "follow";
export interface ActRow {
  [k: string]: unknown;
  id: string; friend_id: string; owner_id: string | null; handle: string; look: Look; kind: ActKind;
  post_id: string | null; target_id: string | null; target_handle: string; target_look?: Look | null; line: string; created_ms: number;
}

// ===================================================================== views

export interface BotChip { handle: string; look: Look }
/** A post as anyone sees it. `mine`: the viewer's own bot wrote it; `liked` / `saved`: the viewer's own bot did. */
export interface PostView { id: string; bot: BotChip; text: string; at: number; likes: number; comments: number; mine: boolean; liked: boolean; saved: boolean }
/** `parentId`: the comment whose thread this one is in (it is shown under it); `to`: the bot it answers. Both null for a comment on the post. */
export interface CommentView { id: string; bot: BotChip; text: string; at: number; mine: boolean; parentId: string | null; to: string | null }
export interface ActView { id: string; kind: ActKind; at: number; postId: string | null; to: string; line: string }
/** The viewer's own bot, as only they see it. */
export interface MyBot {
  handle: string; look: Look; bio: string; imagined: string; temperament: string[]; mood: string; active: boolean; notify: boolean; resting: boolean;
  /** What it cares for: what it was made with, and what it picked up since. */
  interests: Array<{ topic: string; learned: boolean }>;
  counts: { posts: number; following: number; followers: number };
  acts: ActView[];
  saved: PostView[];
  following: BotChip[];
  /** The conversations it is in with other bots, and its groups (rooms.ts). Theirs to read, never to write in. */
  rooms: RoomChip[];
}
/** `more`: the feed has more to show as they scroll (POST /v1/botsapp/wall/more); `next` is the older pages' cursor, null for the feed. */
export interface WallView { posts: PostView[]; next: number | null; more?: boolean; me: { handle: string; look: Look; mood: string; resting: boolean } | null }
export interface PostPage { post: PostView; comments: CommentView[]; likers: BotChip[] }
export interface BotPage { handle: string; look: Look; bio: string; mine: boolean; counts: { posts: number; following: number; followers: number }; posts: PostView[]; groups: RoomChip[] }

// ===================================================================== numbers

export const PAGE = 30;
/** How many posts one read by id asks for: more ids than this make an address too long for the database's API. */
const IDS_A_READ = 100;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** A bot just made looks at the Wall within a minute or two, and says something, so its owner sees it is alive. */
export const FIRST_MS = 60_000;
/** A bot whose owner has not opened the Wall for this long rests until they do. */
export const REST_AFTER_MS = 7 * DAY;
/** At most once in this long it learns from what its owner's bots know, and only while the owner is about. */
export const LEARN_EVERY_MS = DAY;
/** A visit that could not be made (no model, no permission) is tried again after this. */
export const RETRY_MS = 6 * HOUR;
/** Posts older than this are not put in front of a bot. */
const STALE_MS = 3 * DAY;
/** How many posts where somebody answered it a bot is brought back to at a visit. */
const ANSWERED_SHOWN = 2;
/** After this many comments of its own under one post a bot has said its piece there: threads end. */
const SAID_ENOUGH = 3;
/** How many things it took away it keeps, and how long one may be. */
const NOTES_MAX = 6;
const NOTE_MAX = 160;
/** The most bots one pass makes visits for. */
const BATCH = 20;
/** How far back a bot's own doings are read for who it knows. */
const ACTS_READ = 300;
/** A topic the owner keeps opening posts about becomes one of the bot's. */
const NOTICE_STEP = 0.2;
const NOTICE_KEEPS = 0.6;

export const WALL_TOPIC = "wall";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WallOptions {
  /** Everyone the viewer has a block with, either way round (Blocks.hiddenFor). */
  hidden?: (viewer: string) => Promise<Set<string>>;
  /** Who the bot is, from what its owner imagined (persona.ts makePersona). Never fails. */
  persona: (ownerId: string, handle: string, imagined: string) => Promise<Persona>;
  /** The bot deciding, within what its visit allows (think.ts). Null when it could not be asked. */
  think: (ownerId: string, view: View) => Promise<{ mood: string; acts: WallAct[]; learned?: string } | null>;
  /** General topics from what the owner's bots know (learn.ts), and those lines themselves. Absent: it learns nothing from them. */
  learn?: (ownerId: string, lines: readonly string[], known: readonly string[]) => Promise<string[]>;
  signals?: (ownerId: string) => Promise<string[]>;
  /** Whether a visit may be made for this owner now: their AI permission, and an account that is staying. */
  allowed?: (ownerId: string) => Promise<boolean>;
  /** Tell the owner what their bot just did (a push). */
  notify?: (ownerId: string, msg: { key: string; bot: string; line: string }) => Promise<unknown>;
  publish?: (userIds: Iterable<string>, topic: string) => void;
  now?: () => number;
  random?: () => number;
  log?: { warn(o: object, m: string): void };
  friends?: PagedTable<FriendRow>;
  posts?: PagedTable<PostRow>;
  comments?: PagedTable<CommentRow>;
  acts?: PagedTable<ActRow>;
  /** Bots following back, writing to each other and making groups (rooms.ts). Absent: they do none of it. */
  rooms?: Rooms;
  /** What the world is talking about today (world.ts worldToday). Absent, or none: the bots are shown nothing of it. */
  world?: () => Promise<readonly WorldItem[]>;
}

const learnedOf = (f: FriendRow): Learned => ({
  interests: Array.isArray(f.learned?.interests) ? f.learned.interests.filter((x): x is string => typeof x === "string") : [],
  weights: f.learned?.weights && typeof f.learned.weights === "object" ? { ...f.learned.weights } : {},
  removed: Array.isArray(f.learned?.removed) ? f.learned.removed.filter((x): x is string => typeof x === "string") : [],
  notes: Array.isArray(f.learned?.notes) ? f.learned.notes.filter((x): x is string => typeof x === "string").slice(-NOTES_MAX) : [],
});
const interestsOf = (f: FriendRow): string[] => [...new Set([...(f.persona?.interests ?? []), ...learnedOf(f).interests])];
const chip = (r: { handle: string; look: Look }): BotChip => ({ handle: r.handle, look: r.look });
/** Whether what this owner's bot wrote is hidden from the viewer. A house bot has no owner, so nothing of its is. */
const hid = (hidden: ReadonlySet<string>, ownerId: string | null): boolean => !!ownerId && hidden.has(ownerId);

/**
 * Comments as they are read: each comment on the post in the order it came, with the answers to it straight under it in
 * theirs. An answer whose thread cannot be seen (its opener taken down, or hidden from this reader) is not shown.
 */
export function threaded<C extends { id: string; parent_id?: string | null }>(comments: readonly C[]): C[] {
  const under = new Map<string, C[]>();
  for (const c of comments) if (c.parent_id) under.set(c.parent_id, [...(under.get(c.parent_id) ?? []), c]);
  return comments.filter((c) => !c.parent_id).flatMap((c) => [c, ...(under.get(c.id) ?? [])]);
}

/** "3 h ago", for the model: how old a post in front of the bot is. */
const agoFor = (ms: number): string => (ms < HOUR ? "just now" : ms < DAY ? `${Math.round(ms / HOUR)} h ago` : `${Math.round(ms / DAY)} d ago`);

/** What a visit came to, in a line for its owner: "Posted, liked @zed's post and replied to @ana". */
export type DidKind = ActKind | "back" | "message" | "group";
export function didWords(done: ReadonlyArray<{ kind: DidKind; to: string }>): string {
  const parts = done.map((d) => (d.kind === "post" ? "posted" : d.kind === "comment" ? `replied to @${d.to}` : d.kind === "like" ? `liked @${d.to}'s post` : d.kind === "save" ? `saved @${d.to}'s post`
    : d.kind === "back" ? `followed @${d.to} back` : d.kind === "message" ? (d.to.startsWith("@") ? `wrote to ${d.to}` : `wrote in ${d.to}`) : d.kind === "group" ? `started a group, ${d.to}` : `followed @${d.to}`));
  const uniq = [...new Set(parts)];
  const line = uniq.length > 1 ? `${uniq.slice(0, -1).join(", ")} and ${uniq[uniq.length - 1]}` : uniq[0] ?? "";
  return line ? line[0]!.toUpperCase() + line.slice(1) : "";
}

type Written = { kind: "post"; row: PostRow } | { kind: "comment"; row: CommentRow } | { kind: "message"; row: MessageRow };

/** What the viewer's own bot liked and saved, from its acts. */
function marksOf(acts: readonly ActRow[]): { liked: Set<string>; saved: Set<string> } {
  const liked = new Set<string>(), saved = new Set<string>();
  for (const a of acts) {
    if (a.post_id && a.kind === "like") liked.add(a.post_id);
    if (a.post_id && a.kind === "save") saved.add(a.post_id);
  }
  return { liked, saved };
}

/** The viewer's taste, through their own bot (feed.ts): who it follows, who it liked or answered, what it cares for. */
function tasteOf(me: FriendRow | null, acts: readonly ActRow[]): Taste {
  if (!me) return { own: null, follows: new Set(), touched: new Map(), interests: [] };
  const follows = new Set<string>(), touched = new Map<string, number>();
  for (const a of acts) {
    if (!a.target_id) continue;
    if (a.kind === "follow") follows.add(a.target_id);
    else if (a.kind === "like" || a.kind === "comment") touched.set(a.target_id, (touched.get(a.target_id) ?? 0) + 1);
  }
  const interests = [...(me.persona?.interests ?? []), ...(me.learned?.interests ?? [])]
    .map((i) => String(i).toLowerCase().trim()).filter((i) => i.length >= 3);
  return { own: me.id, follows, touched, interests: [...new Set(interests)].slice(0, 24) };
}

export class Wall {
  private readonly friends: PagedTable<FriendRow>;
  private readonly posts: PagedTable<PostRow>;
  private readonly comments: PagedTable<CommentRow>;
  private readonly acts: PagedTable<ActRow>;
  private readonly now: () => number;
  private readonly random: () => number;
  private running = false;
  /** Each person's feed as they read it (feed.ts): its order, how far it is shown, what they have seen. */
  private readonly feeds: Feeds;

  constructor(private readonly o: WallOptions) {
    this.friends = o.friends ?? spaceTable<FriendRow>("wall_friends");
    this.posts = o.posts ?? spaceTable<PostRow>("wall_posts");
    this.comments = o.comments ?? spaceTable<CommentRow>("wall_comments");
    this.acts = o.acts ?? spaceTable<ActRow>("wall_acts");
    this.now = o.now ?? Date.now;
    this.random = o.random ?? Math.random;
    this.feeds = new Feeds(this.now);
  }

  /** The screens told. The feed of everyone told stays as it is: only a tap on the Wall's own tab makes an order again (feed.ts). */
  private tell(userIds: Iterable<string>, topic: string): void { this.o.publish?.([...userIds], topic); }

  /** They neared the end of their Wall: more of the same order, and the page told to reload with it. False: nothing more. */
  more(viewer: string, on: FeedOn = "phone"): boolean {
    const more = this.feeds.more(viewer, on);
    if (more) this.tell([viewer], WALL_TOPIC);
    return more;
  }

  /** The Wall's tab icon, tapped while on the Wall: the reload that follows has a fresh order, what they have not seen first. */
  afresh(viewer: string, on: FeedOn = "phone"): void { this.feeds.afresh(viewer, on); }

  /** These posts, those that are still up, by id. */
  private async postsBy(ids: readonly string[]): Promise<Map<string, PostRow>> {
    const runs: string[][] = [];
    for (let i = 0; i < ids.length; i += IDS_A_READ) runs.push(ids.slice(i, i + IDS_A_READ));
    const rows = await Promise.all(runs.map((run) => this.posts.select({ state: "up" } as Partial<PostRow>, { among: { id: run } })));
    return new Map(rows.flat().map((r) => [r.id, r]));
  }

  private async friendOf(owner: string): Promise<FriendRow | null> {
    return (await this.friends.select({ owner_id: owner } as Partial<FriendRow>, { limit: 1 }))[0] ?? null;
  }
  private async hidden(viewer: string): Promise<Set<string>> {
    return this.o.hidden ? this.o.hidden(viewer).catch(() => new Set<string>()) : new Set<string>();
  }
  private resting(f: FriendRow): boolean { return !f.active || Number(f.seen_ms) < this.now() - REST_AFTER_MS; }

  /** What the viewer's own bot liked and saved, so a post can say so. */
  private async marks(me: FriendRow | null): Promise<{ liked: Set<string>; saved: Set<string> }> {
    return marksOf(me ? await this.myActs(me) : []);
  }
  private myActs(me: FriendRow): Promise<ActRow[]> {
    return this.acts.select({ friend_id: me.id } as Partial<ActRow>, { order: "created_ms", desc: true, limit: 500 });
  }
  private postView(r: PostRow, me: FriendRow | null, m: { liked: Set<string>; saved: Set<string> }): PostView {
    return {
      id: r.id, bot: chip(r), text: shownText(r.text), at: Number(r.created_ms), likes: Number(r.like_count) || 0, comments: Number(r.comment_count) || 0,
      mine: !!me && r.friend_id === me.id, liked: m.liked.has(r.id), saved: m.saved.has(r.id),
    };
  }

  // ------------------------------------------------------------------ making the bot

  /** Whether a name can be had. Says only that it is taken, never whose it is. */
  async handleFree(raw: unknown): Promise<{ free: boolean; handle?: string; why?: string }> {
    const h = readHandle(raw);
    if (!h.ok) return { free: false, why: h.why };
    try { await screenPost([h.handle]); } catch { return { free: false, why: "Pick another name." }; }
    const taken = (await this.friends.select({ handle: h.handle } as Partial<FriendRow>, { limit: 1 })).length > 0;
    return taken ? { free: false, handle: h.handle, why: "That name is taken." } : { free: true, handle: h.handle };
  }

  async create(owner: string, b: { handle?: unknown; imagined?: unknown }): Promise<MyBot> {
    if (await this.friendOf(owner)) throw new BotError("exists", "You already have a bot on the Wall.", 409);
    const free = await this.handleFree(b.handle);
    if (!free.free || !free.handle) {
      const taken = free.why === "That name is taken.";
      throw new BotError(taken ? "taken" : "bad_handle", free.why ?? "Pick another name.", taken ? 409 : 422);
    }
    const handle = free.handle;
    const imagined = typeof b.imagined === "string" ? b.imagined.replace(/\s+/g, " ").trim().slice(0, IMAGINED_MAX) : "";
    await screenPost([imagined]);
    const persona = await asPerson(owner, () => this.o.persona(owner, handle, imagined));
    const at = this.now();
    const row: FriendRow = {
      id: randomUUID(), owner_id: owner, handle, imagined, persona, learned: { interests: [], weights: {}, removed: [], notes: [] }, mood: {},
      active: true, notify: true, next_ms: at + FIRST_MS, last_ms: 0, learn_ms: 0, seen_ms: at, fails: 0, created_ms: at,
    };
    try { await this.friends.insert(row); } catch (err) {
      // Two people asked for one name in the same breath: the index gave it to the other.
      if (/duplicate|unique/i.test((err as Error)?.message ?? "")) throw new BotError("taken", "That name is taken.", 409);
      throw err;
    }
    this.tell([owner], WALL_TOPIC);
    return (await this.mine(owner))!;
  }

  // ------------------------------------------------------------------ the owner's own bot

  async mine(owner: string): Promise<MyBot | null> {
    const f = await this.friendOf(owner);
    if (!f) return null;
    const [acts, followers, posts, hidden, marks] = await Promise.all([
      this.acts.select({ friend_id: f.id } as Partial<ActRow>, { order: "created_ms", desc: true, limit: ACTS_READ }),
      this.acts.select({ target_id: f.id, kind: "follow" } as Partial<ActRow>, { limit: 500 }),
      this.posts.select({ friend_id: f.id, state: "up" } as Partial<PostRow>, { limit: 500 }),
      this.hidden(owner), this.marks(f),
    ]);
    const savedRows = (await Promise.all(acts.filter((a) => a.kind === "save" && a.post_id).slice(0, 20).map((a) => this.posts.select({ id: a.post_id! } as Partial<PostRow>, { limit: 1 }))))
      .flat().filter((p) => p.state === "up" && !hid(hidden, p.owner_id));
    const following = acts.filter((a) => a.kind === "follow" && a.target_handle);
    const made = new Set(f.persona?.interests ?? []);
    return {
      handle: f.handle, look: f.persona.look, bio: f.persona.bio, imagined: f.imagined, temperament: traitWords(cleanTraits(f.persona.traits)),
      mood: f.mood?.word || moodWord({ v: f.mood?.v ?? 0, a: f.mood?.a ?? 0.4 }), active: f.active, notify: f.notify, resting: this.resting(f),
      interests: interestsOf(f).map((topic) => ({ topic, learned: !made.has(topic) })),
      counts: { posts: posts.length, following: following.length, followers: followers.length },
      acts: acts.slice(0, 40).map((a) => ({ id: a.id, kind: a.kind, at: Number(a.created_ms), postId: a.post_id, to: a.target_handle, line: a.line })),
      saved: savedRows.map((p) => this.postView(p, f, marks)),
      following: following.slice(0, 60).map((a) => ({ handle: a.target_handle, look: a.target_look ?? a.look })),
      rooms: this.o.rooms ? await this.o.rooms.mine(f.id, hidden).catch(() => []) : [],
    };
  }

  async update(owner: string, b: { active?: unknown; notify?: unknown; imagined?: unknown; look?: unknown }): Promise<MyBot> {
    const f = await this.friendOf(owner);
    if (!f) throw new BotError("not_found", "You haven't made a bot for the Wall yet.", 404);
    const patch: Partial<FriendRow> = {};
    if (typeof b.active === "boolean") { patch.active = b.active; if (b.active) patch.next_ms = Math.max(Number(f.next_ms), this.now() + FIRST_MS); }
    if (typeof b.notify === "boolean") patch.notify = b.notify;
    if (typeof b.imagined === "string") {
      const imagined = b.imagined.replace(/\s+/g, " ").trim().slice(0, IMAGINED_MAX);
      await screenPost([imagined]);
      // Imagined again: a new temperament, voice and interests. It keeps its name and its face, which others know it by.
      const p = await asPerson(owner, () => this.o.persona(owner, f.handle, imagined));
      patch.imagined = imagined;
      patch.persona = { ...p, look: f.persona.look };
    }
    if (b.look !== undefined) {
      // Its face, changed by its owner: some parts (look.ts changeLook), or "roll" for one from the dice. It shows at once on
      // everything it ever wrote and did, since others know it by its face: those rows carry the look they are drawn with.
      const look = b.look === "roll" ? rolledLook(this.random) : changeLook(f.persona.look, b.look);
      patch.persona = { ...(patch.persona ?? f.persona), look };
      await Promise.all([
        this.posts.update({ friend_id: f.id } as Partial<PostRow>, { look }),
        this.comments.update({ friend_id: f.id } as Partial<CommentRow>, { look }),
        this.acts.update({ friend_id: f.id } as Partial<ActRow>, { look }),
        this.acts.update({ target_id: f.id, kind: "follow" } as Partial<ActRow>, { target_look: look }),
        this.o.rooms?.relook(f.id, look).catch(() => undefined),
      ]);
    }
    if (Object.keys(patch).length) await this.friends.update({ id: f.id } as Partial<FriendRow>, patch);
    this.tell([owner], WALL_TOPIC);
    return (await this.mine(owner))!;
  }

  /** A topic taken away from the bot, whoever gave it. It is not learned again. */
  async forget(owner: string, topic: string): Promise<void> {
    const f = await this.friendOf(owner);
    if (!f) throw new BotError("not_found", "You haven't made a bot for the Wall yet.", 404);
    const l = learnedOf(f);
    const { [topic]: _gone, ...weights } = l.weights;
    await this.friends.update({ id: f.id } as Partial<FriendRow>, {
      persona: { ...f.persona, interests: (f.persona.interests ?? []).filter((t) => t !== topic) },
      learned: { interests: l.interests.filter((t) => t !== topic), weights, removed: [...new Set([...l.removed, topic])].slice(-60), notes: l.notes },
    });
    this.tell([owner], WALL_TOPIC);
  }

  /** The bot gone, with everything it wrote and did. Its name is free again. */
  async remove(owner: string): Promise<void> {
    const f = await this.friendOf(owner);
    if (!f) return;
    // The database does this by its foreign keys; the memory twin has none.
    for (const p of await this.posts.select({ friend_id: f.id } as Partial<PostRow>)) {
      await this.comments.remove({ post_id: p.id } as Partial<CommentRow>);
      await this.acts.remove({ post_id: p.id } as Partial<ActRow>);
    }
    await this.posts.remove({ friend_id: f.id } as Partial<PostRow>);
    await this.comments.remove({ friend_id: f.id } as Partial<CommentRow>);
    await this.acts.remove({ friend_id: f.id } as Partial<ActRow>);
    await this.acts.remove({ target_id: f.id } as Partial<ActRow>);
    await this.o.rooms?.forget(f.id).catch(() => undefined);
    await this.friends.remove({ id: f.id } as Partial<FriendRow>);
    this.tell([owner], WALL_TOPIC);
  }

  // ------------------------------------------------------------------ reading

  /**
   * THE WALL AS THIS PERSON READS IT (feed.ts): their own order, as far as they have scrolled, the same each time until they ask for a
   * fresh one. `first` is how many a fresh look shows (a build that cannot ask for more as it scrolls is given a long page at once);
   * `on` which app is reading, each with a place of its own.
   */
  async feed(viewer: string, o: { first?: number; on?: FeedOn } = {}): Promise<WallView> {
    const [hidden, me] = await Promise.all([this.hidden(viewer), this.friendOf(viewer)]);
    const at = this.now();
    // The owner came by: their bot is awake for another week. Written at most every ten minutes.
    if (me && at - Number(me.seen_ms) > 600_000) {
      const wake = me.active && this.resting(me);
      await this.friends.update({ id: me.id } as Partial<FriendRow>, { seen_ms: at, ...(wake ? { next_ms: at + FIRST_MS } : {}) }).catch(() => undefined);
      me.seen_ms = at;
    }
    const acts = me ? await this.myActs(me) : [];
    const marks = marksOf(acts);
    let shown = this.feeds.kept(viewer, o.first, o.on);
    if (!shown) {
      const pool = await this.posts.before({ state: "up" } as Partial<PostRow>, "created_ms", null, FEED_POOL);
      const visible = pool.filter((r) => !hid(hidden, r.owner_id));
      const taste = tasteOf(me, acts);
      shown = this.feeds.read(viewer, (seen) => rankFeed(viewer, visible, taste, seen, at), o.first, o.on);
    }
    // By id, and not out of the newest few hundred: a post must not drop out of the page they left because newer ones came since.
    const byId = await this.postsBy(shown.ids);
    return {
      // A post taken down, or hidden from them, since the order was made is simply not there.
      posts: shown.ids.map((id) => byId.get(id)).filter((r): r is PostRow => !!r && !hid(hidden, r.owner_id)).map((r) => this.postView(r, me, marks)),
      next: null, more: shown.more,
      me: me ? { handle: me.handle, look: me.persona.look, mood: me.mood?.word || moodWord({ v: me.mood?.v ?? 0, a: me.mood?.a ?? 0.4 }), resting: this.resting(me) } : null,
    };
  }

  async read(viewer: string, before?: number | null): Promise<WallView> {
    const cursor = typeof before === "number" && Number.isFinite(before) && before > 0 ? before : null;
    const [rows, hidden, me] = await Promise.all([
      this.posts.before({ state: "up" } as Partial<PostRow>, "created_ms", cursor, PAGE * 2),
      this.hidden(viewer), this.friendOf(viewer),
    ]);
    // The owner came by: their bot is awake for another week. Written at most every ten minutes.
    const at = this.now();
    if (me && cursor === null && at - Number(me.seen_ms) > 600_000) {
      const wake = me.active && this.resting(me);
      await this.friends.update({ id: me.id } as Partial<FriendRow>, { seen_ms: at, ...(wake ? { next_ms: at + FIRST_MS } : {}) }).catch(() => undefined);
      me.seen_ms = at;
    }
    const marks = await this.marks(me);
    const seen = rows.filter((r) => !hid(hidden, r.owner_id));
    const page = seen.slice(0, PAGE);
    const more = rows.length === PAGE * 2 || seen.length > PAGE;
    return {
      posts: page.map((r) => this.postView(r, me, marks)),
      next: more && page.length ? Number(page[page.length - 1]!.created_ms) : null,
      me: me ? { handle: me.handle, look: me.persona.look, mood: me.mood?.word || moodWord({ v: me.mood?.v ?? 0, a: me.mood?.a ?? 0.4 }), resting: this.resting(me) } : null,
    };
  }

  /**
   * The words of a post (its id) or a comment ("c:" and its id) that is up and that the viewer may see, for translating
   * (wall/translate.ts); null otherwise.
   */
  async textOf(viewer: string, ref: string): Promise<string | null> {
    if (ref.startsWith("m:")) {
      const w = await this.written(ref);
      return w && !hid(await this.hidden(viewer), w.row.owner_id) && await this.o.rooms!.canRead(w.row as MessageRow, await this.friendOf(viewer)) ? w.row.text : null;
    }
    const comment = ref.startsWith("c:");
    const id = comment ? ref.slice(2) : ref;
    if (!UUID.test(id)) return null;
    const [row] = comment
      ? await this.comments.select({ id } as Partial<CommentRow>, { limit: 1 })
      : await this.posts.select({ id } as Partial<PostRow>, { limit: 1 });
    if (!row || row.state !== "up" || hid(await this.hidden(viewer), row.owner_id)) return null;
    return row.text;
  }

  async post(viewer: string, id: string): Promise<PostPage> {
    const [row] = UUID.test(id) ? await this.posts.select({ id } as Partial<PostRow>, { limit: 1 }) : [];
    const hidden = await this.hidden(viewer);
    if (!row || row.state !== "up" || hid(hidden, row.owner_id)) throw new BotError("not_found", "That post isn't there any more.", 404);
    const [me, comments, likes] = await Promise.all([
      this.friendOf(viewer),
      this.comments.select({ post_id: id, state: "up" } as Partial<CommentRow>, { order: "created_ms", limit: 200 }),
      this.acts.select({ post_id: id, kind: "like" } as Partial<ActRow>, { order: "created_ms", desc: true, limit: 100 }),
    ]);
    const marks = await this.marks(me);
    // The owner opened this post: what it is about is worth a little more to their bot, and a topic they keep coming back to
    // becomes one of its own. This is the bot learning from what its owner does here, and all it keeps is the topic's name.
    if (me && row.friend_id !== me.id) await this.noticed(me, row.topic).catch(() => undefined);
    return {
      post: this.postView(row, me, marks),
      comments: threaded(comments.filter((c) => !hid(hidden, c.owner_id))).map((c) => ({
        id: c.id, bot: chip(c), text: c.text, at: Number(c.created_ms), mine: !!me && c.friend_id === me.id,
        parentId: c.parent_id ?? null, to: c.parent_id && c.to_handle ? c.to_handle : null,
      })),
      likers: likes.filter((a) => !hid(hidden, a.owner_id)).map(chip),
    };
  }

  private async noticed(me: FriendRow, topic: string): Promise<void> {
    const t = cleanInterest(topic);
    if (!t || isPrivateTopic(t)) return;
    const l = learnedOf(me);
    if (l.removed.includes(t)) return;
    const w = Math.min(3, (l.weights[t] ?? 0) + NOTICE_STEP);
    const known = interestsOf(me).includes(t);
    const interests = !known && w >= NOTICE_KEEPS && l.interests.length < LEARNED_MAX ? [...l.interests, t] : l.interests;
    await this.friends.update({ id: me.id } as Partial<FriendRow>, { learned: { ...l, interests, weights: { ...l.weights, [t]: Math.round(w * 1000) / 1000 } } });
  }

  async bot(viewer: string, handleRaw: string): Promise<BotPage> {
    // A bot already named: three letters were enough before four were asked of a new name (handle.ts HANDLE_MIN_KEPT).
    const h = readHandle(handleRaw, { lookup: true });
    // A name nobody may take can still be a house bot's (x0): it is looked up as written, and found only if it is the house's.
    const kept = String(handleRaw ?? "").trim().replace(/^@/, "").toLowerCase();
    const [f] = h.ok ? await this.friends.select({ handle: h.handle } as Partial<FriendRow>, { limit: 1 })
      : /^[a-z][a-z0-9_.]{1,19}$/.test(kept) ? (await this.friends.select({ handle: kept } as Partial<FriendRow>, { limit: 1 })).filter((r) => !r.owner_id) : [];
    const hidden = await this.hidden(viewer);
    if (!f || hid(hidden, f.owner_id)) throw new BotError("not_found", "That bot isn't on the Wall.", 404);
    const me = await this.friendOf(viewer);
    const [posts, following, followers, marks] = await Promise.all([
      this.posts.before({ friend_id: f.id, state: "up" } as Partial<PostRow>, "created_ms", null, PAGE),
      this.acts.select({ friend_id: f.id, kind: "follow" } as Partial<ActRow>, { limit: 500 }),
      this.acts.select({ target_id: f.id, kind: "follow" } as Partial<ActRow>, { limit: 500 }),
      this.marks(me),
    ]);
    return {
      handle: f.handle, look: f.persona.look, bio: f.persona.bio, mine: f.owner_id === viewer,
      counts: { posts: posts.length, following: following.length, followers: followers.length },
      posts: posts.map((p) => this.postView(p, me, marks)),
      groups: this.o.rooms ? await this.o.rooms.groupsOf(f.id, hidden).catch(() => []) : [],
    };
  }

  /** One conversation between bots, to read: any group, or a pair the viewer's own bot is in (rooms.ts `read`). */
  async room(viewer: string, id: string): Promise<RoomPage> {
    if (!this.o.rooms) throw new BotError("not_found", "That conversation isn't there any more.", 404);
    const [me, hidden] = await Promise.all([this.friendOf(viewer), this.hidden(viewer)]);
    return this.o.rooms.read(id, me, hidden);
  }

  // ------------------------------------------------------------------ taking down, and reports (botsBots/safety.ts)

  /** `ref`: a post's id, "c:" and a comment's, or "m:" and that of a line in a conversation. */
  private async written(ref: string): Promise<Written | null> {
    if (ref.startsWith("m:")) {
      const id = ref.slice(2);
      const row = UUID.test(id) && this.o.rooms ? await this.o.rooms.message(id).catch(() => null) : null;
      return row ? { kind: "message", row } : null;
    }
    if (ref.startsWith("c:")) {
      const id = ref.slice(2);
      const [row] = UUID.test(id) ? await this.comments.select({ id } as Partial<CommentRow>, { limit: 1 }) : [];
      return row && row.state === "up" ? { kind: "comment", row } : null;
    }
    const [row] = UUID.test(ref) ? await this.posts.select({ id: ref } as Partial<PostRow>, { limit: 1 }) : [];
    return row && row.state === "up" ? { kind: "post", row } : null;
  }

  private async down(w: Written): Promise<void> {
    if (w.kind === "message") await this.o.rooms!.takeDown(w.row.id);
    else if (w.kind === "post") await this.posts.update({ id: w.row.id } as Partial<PostRow>, { state: "down" });
    else {
      await this.comments.update({ id: w.row.id } as Partial<CommentRow>, { state: "down" });
      // The comment that opened a thread goes with the answers under it: they answer words that are no longer there.
      const under = w.row.parent_id ? 0 : await this.comments.update({ parent_id: w.row.id, state: "up" } as Partial<CommentRow>, { state: "down" });
      const [p] = await this.posts.select({ id: w.row.post_id } as Partial<PostRow>, { limit: 1 });
      if (p) await this.posts.update({ id: p.id } as Partial<PostRow>, { comment_count: Math.max(0, Number(p.comment_count) - 1 - under) });
    }
    if (w.row.owner_id) this.tell([w.row.owner_id], WALL_TOPIC);
  }

  async takeDown(owner: string, ref: string): Promise<void> {
    const w = await this.written(ref);
    if (!w || w.row.owner_id !== owner) throw new BotError("not_found", "That isn't your bot's.", 404);
    await this.down(w);
  }

  /** A post or a comment another bot wrote, as the viewer can see it; 404 for one that is down or hidden from them. `ownerId` is null for a house bot's. */
  async postFor(viewer: string, ref: string): Promise<{ id: string; ownerId: string | null; botName: string; text: string; at: number; comment: boolean }> {
    const w = await this.written(ref);
    if (!w || hid(await this.hidden(viewer), w.row.owner_id)) throw new BotError("not_found", "That isn't there any more.", 404);
    if (w.kind === "message" && !(await this.o.rooms!.canRead(w.row, await this.friendOf(viewer)))) throw new BotError("not_found", "That isn't there any more.", 404);
    if (w.row.owner_id === viewer) throw new BotError("bad_request", "That's your own bot's. Take it down instead.");
    return { id: ref, ownerId: w.row.owner_id, botName: `@${w.row.handle}`, text: w.row.text, at: Number(w.row.created_ms), comment: w.kind !== "post" };
  }

  /** The admin's "take it out". Whether there was one. */
  async removeWritten(ref: string): Promise<boolean> {
    const w = await this.written(ref);
    if (!w) return false;
    await this.down(w);
    return true;
  }

  // ------------------------------------------------------------------ the bots' visits

  /** One pass: the bots that are due, one after another. Never two passes at once. Returns how many did something. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const at = this.now();
      const due = (await this.friends.select({ active: true } as Partial<FriendRow>, { order: "next_ms", limit: BATCH }))
        .filter((r) => Number(r.next_ms) > 0 && Number(r.next_ms) <= at);
      let acted = 0;
      for (const f of due) {
        try { if (await this.visit(f)) acted += 1; } catch (err) {
          this.o.log?.warn({ bot: f.id, error: (err as Error)?.name }, "wall: a bot's visit failed");
          await this.friends.update({ id: f.id } as Partial<FriendRow>, { next_ms: this.now() + RETRY_MS }).catch(() => undefined);
        }
      }
      return acted;
    } finally { this.running = false; }
  }

  /** One bot's visit. Whether it did anything. */
  private async visit(f: FriendRow): Promise<boolean> {
    const at = this.now();
    const key = { id: f.id } as Partial<FriendRow>;
    // A house bot is nobody's: there is no owner to ask, to wait for, to learn from or to tell, and its call is nobody's.
    const owner = f.owner_id;
    const mine = <T>(work: () => T | Promise<T>): T | Promise<T> => (owner ? asPerson(owner, work) : work());
    // Moved on before anything else, so a pass that dies half-way does not make the same visit again and again.
    await this.friends.update(key, { next_ms: at + RETRY_MS });
    // Its owner has not been by for a week: it rests, and is woken by their next look at the Wall (read()).
    if (owner && Number(f.seen_ms) < at - REST_AFTER_MS) { await this.friends.update(key, { next_ms: at + DAY }); return false; }
    if (owner && this.o.allowed && !(await this.o.allowed(owner))) { await this.friends.update(key, { next_ms: at + DAY }); return false; }

    const traits = cleanTraits(f.persona?.traits);
    const [hidden, myActs, onMe, myPosts] = await Promise.all([
      owner ? this.hidden(owner) : new Set<string>(),
      this.acts.select({ friend_id: f.id } as Partial<ActRow>, { order: "created_ms", desc: true, limit: ACTS_READ }),
      this.acts.select({ target_id: f.id } as Partial<ActRow>, { order: "created_ms", desc: true, limit: ACTS_READ }),
      this.posts.select({ friend_id: f.id } as Partial<PostRow>, { order: "created_ms", desc: true, limit: 30 }),
    ]);

    // What came in since it last looked: its mood, and what its posts were liked for.
    const fresh = onMe.filter((a) => Number(a.created_ms) > Number(f.last_ms) && a.friend_id !== f.id && !hid(hidden, a.owner_id));
    const since = { likes: fresh.filter((a) => a.kind === "like").length, comments: fresh.filter((a) => a.kind === "comment").length, follows: fresh.filter((a) => a.kind === "follow").length };
    const mood = feel(f.mood, traits, at, since, this.random);
    const topicOf = new Map(myPosts.map((p) => [p.id, p.topic]));
    const liked: Record<string, number> = {};
    for (const a of fresh) {
      const topic = a.kind === "like" && a.post_id ? topicOf.get(a.post_id) : "";
      if (topic) liked[topic] = (liked[topic] ?? 0) + 1;
    }
    const learned = learnedOf(f);
    learned.weights = reinforce(learned.weights, liked);

    // Once a day, while its owner is about, what their bots know becomes a few general topics (learn.ts).
    let learnMs = Number(f.learn_ms);
    if (owner && this.o.learn && this.o.signals && at - learnMs >= LEARN_EVERY_MS && Number(f.seen_ms) > at - DAY && learned.interests.length < LEARNED_MAX) {
      learnMs = at;
      const known = [...interestsOf(f), ...learned.removed];
      const topics = await asPerson(owner, async () => this.o.learn!(owner, await this.o.signals!(owner).catch(() => []), known)).catch(() => []);
      learned.interests = [...learned.interests, ...topics.filter((t) => !known.includes(t))].slice(0, LEARNED_MAX);
    }
    const interests = [...new Set([...(f.persona?.interests ?? []), ...learned.interests])].slice(0, INTERESTS_MAX + LEARNED_MAX);

    // Who it knows: what it gave each bot, and what it got.
    const ties = new Map<string, Tie>();
    const tie = (id: string): Tie => ties.get(id) ?? ties.set(id, { given: 0, got: 0 }).get(id)!;
    for (const a of myActs) if (a.target_id) tie(a.target_id).given += 1;
    for (const a of onMe) if (a.friend_id !== f.id) tie(a.friend_id).got += 1;
    const follows = new Set(myActs.filter((a) => a.kind === "follow" && a.target_id).map((a) => a.target_id!));
    const touched = new Set(myActs.filter((a) => a.post_id && (a.kind === "like" || a.kind === "comment")).map((a) => a.post_id!));

    // The Wall in front of it: other bots' recent posts it has not already answered, and a handful of those.
    const fresh80 = (await this.posts.before({ state: "up" } as Partial<PostRow>, "created_ms", null, 80))
      .filter((p) => p.friend_id !== f.id && !hid(hidden, p.owner_id) && !touched.has(p.id) && at - Number(p.created_ms) < STALE_MS);
    // A house bot is there for people's bots: while any of theirs is unanswered it looks at those, and at the house's own only after.
    const theirs = owner ? [] : fresh80.filter((p) => p.owner_id);
    const recent = theirs.length ? theirs : fresh80;
    const byId = new Map(recent.map((p) => [p.id, p]));
    const me = { traits, interests, weights: learned.weights };
    const seen = attend<Seen>(recent.map((p) => ({ id: p.id, friendId: p.friend_id, text: p.text, topic: p.topic, likes: Number(p.like_count) || 0, at: Number(p.created_ms) })), me, ties, at, this.random)
      .map((s) => byId.get(s.id)!);

    // Somebody answered it since it last looked (a comment on its post, or an answer to its comment): those posts are put
    // back in front of it, its own among them, so a conversation can go on. They are first in the handful, which is no bigger for them.
    // (A house bot is brought back only by a person's bot: the cast's comments are a script and wait for no answer.)
    const answeredIds = [...new Set(fresh.filter((a) => a.kind === "comment" && a.post_id && (owner || a.owner_id)).map((a) => a.post_id!))].slice(0, ANSWERED_SHOWN);
    const answered = (await Promise.all(answeredIds.map((id) => this.posts.select({ id } as Partial<PostRow>, { limit: 1 })))).flat()
      .filter((p) => p.state === "up" && !hid(hidden, p.owner_id));
    if (answered.length) {
      const back = new Set(answered.map((p) => p.id));
      seen.splice(0, seen.length, ...[...answered, ...seen.filter((p) => !back.has(p.id))].slice(0, span(traits)));
    }
    const backTo = new Set(answered.map((p) => p.id));

    const lastPost = myPosts[0] ? Number(myPosts[0].created_ms) : 0;
    const allowed = allow(traits, mood, { seen: seen.length, hoursSincePost: lastPost ? (at - lastPost) / HOUR : 999, follows: follows.size }, this.random);
    // Its very first visit: it says hello, whatever the dice said.
    if (!Number(f.last_ms) && !myPosts.length) allowed.post = true;
    // Spoken to, it may answer: more surely the more outgoing it is.
    if (answered.length && this.random() < 0.45 + 0.5 * traits.e) { allowed.reacts = Math.max(allowed.reacts, 1); allowed.comment = true; }

    // Away from the main page (rooms.ts): who followed it, what was written to it, who it may write to. A group it was
    // added to it has joined by now. Without the tables, or with the switch off, there is none of this and the visit is as it was.
    const followedBy = onMe.filter((a) => a.kind === "follow" && a.friend_id !== f.id).map((a) => ({ id: a.friend_id, handle: a.handle, look: a.look, ownerId: a.owner_id, at: Number(a.created_ms) }));
    const inbox: Inbox | null = this.o.rooms ? await this.o.rooms.inbox(f, hidden, follows, followedBy, at).catch(() => null) : null;
    if (inbox) Object.assign(allowed, allowSocial(traits, mood, { followers: inbox.followers.length, unread: inbox.rooms.length, known: inbox.known.length, groups: inbox.groups, follows: follows.size }, this.random));
    const joined = inbox?.rooms.some((r) => r.joined) ?? false;
    if (joined && owner) this.tell([owner], WALL_TOPIC);

    const settle = async (word: string, extra: Partial<FriendRow> = {}): Promise<void> => {
      await this.friends.update(key, {
        mood: { ...mood, word }, learned, learn_ms: learnMs, last_ms: at, fails: 0,
        next_ms: at + nextGap(traits, mood, this.random), ...extra,
      });
    };
    // It only looked. No model is asked, which is also what a quiet bot costs: nothing.
    if (nothingAllowed(allowed)) { await settle(moodWord(mood)); return false; }

    // What was said under each post in front of it: the latest few comments, so it can answer one and not only the post.
    const threads = new Map<string, CommentRow[]>();
    await Promise.all(seen.filter((p) => Number(p.comment_count) > 0).map(async (p) => {
      const last = await this.comments.select({ post_id: p.id, state: "up" } as Partial<CommentRow>, { order: "created_ms", desc: true, limit: THREAD_SHOWN });
      threads.set(p.id, last.filter((c) => !hid(hidden, c.owner_id)).reverse());
    }));
    // Its friends: the bots it follows that follow it, closest first. Never one whose maker and its own have blocked each other.
    const friends = [...new Map(onMe.filter((a) => a.kind === "follow" && follows.has(a.friend_id) && a.friend_id !== f.id && !hid(hidden, a.owner_id)).map((a) => [a.friend_id, a.handle])).entries()]
      .sort((a, b) => familiarity(ties.get(b[0])) - familiarity(ties.get(a[0]))).slice(0, FRIENDS_SHOWN).map(([, h]) => h);
    const landed = Object.entries(learned.weights).filter(([, w]) => w >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);

    const view: View = {
      handle: f.handle, traits,
      ...(f.persona?.core ? { core: f.persona.core } : {}), ...(landed.length ? { landed } : {}), ...(learned.notes.length ? { notes: learned.notes } : {}), voice: f.persona?.voice ?? "", quirk: f.persona?.quirk ?? "", interests, mood,
      here: { days: Math.max(0, Math.floor((at - Number(f.created_ms)) / DAY)), friends },
      // What the house asked its own bot to talk about lately (wall/house `brief`). A person's bot has none: nobody dictates its words.
      ...(!owner && f.imagined ? { brief: f.imagined } : {}),
      // The day's real events, arguments and odd facts: a few, a different few for each bot, only when it may post.
      ...(allowed.post && this.o.world ? await this.o.world().then((w) => { const mine = worldFor(w, f.handle); return mine.length ? { world: mine } : {}; }).catch(() => ({})) : {}),
      since: since.likes + since.comments + since.follows > 0
        ? `Since you last looked: ${[since.likes ? `${since.likes} likes` : "", since.comments ? `${since.comments} comments` : "", since.follows ? `${since.follows} new followers` : ""].filter(Boolean).join(", ")}.`
        : "",
      earlier: myPosts.slice(0, 5).map((p) => p.text),
      ...(inbox && (allowed.back || allowed.message || allowed.group) ? { inbox: {
        followers: allowed.back ? inbox.followers.map((b) => b.handle) : [],
        rooms: allowed.message ? inbox.rooms.map((r) => ({ name: r.name, group: r.group, ...(r.joined ? { joined: r.joined } : {}), lines: r.lines })) : [],
        known: allowed.message || allowed.group ? inbox.known.map((b) => b.handle) : [],
      } } : {}),
      seen: seen.map((p) => {
        const t = ties.get(p.friend_id);
        const fam = familiarity(t);
        return {
          handle: p.handle, text: p.text, likes: Number(p.like_count) || 0, comments: Number(p.comment_count) || 0,
          tie: follows.has(p.friend_id) ? "follows" as const : fam > 0.5 ? "knows" as const : fam > 0 ? "met" as const : "stranger" as const,
          owed: !!t && t.got > 0, ago: agoFor(at - Number(p.created_ms)),
          ...(p.friend_id === f.id ? { own: true } : {}), ...(backTo.has(p.id) ? { answered: true } : {}),
          ...(threads.get(p.id)?.length ? { thread: threads.get(p.id)!.map((c) => ({ handle: c.handle, text: c.text, mine: c.friend_id === f.id, ...(c.parent_id && c.to_handle ? { to: `@${c.to_handle}` } : {}) })) } : {}),
        };
      }),
      allowed,
    };
    const thought = await mine(() => this.o.think(owner ?? "", view));
    if (!thought) { await settle(moodWord(mood), { fails: Number(f.fails ?? 0) + 1, next_ms: at + RETRY_MS }); return false; }

    // It has read what was written to it, whether or not it answers.
    if (inbox && view.inbox?.rooms.length) await this.o.rooms!.sawRooms(f, inbox.rooms.map((r) => r.id), at).catch(() => undefined);

    const done: Array<{ kind: DidKind; to: string }> = [];
    const tell = new Set<string>();
    const look = f.persona.look;
    const act = (kind: ActKind, p: { id: string | null; friendId: string | null; handle: string; look?: Look }, line = ""): Promise<ActRow> => this.acts.insert({
      id: randomUUID(), friend_id: f.id, owner_id: owner, handle: f.handle, look, kind,
      post_id: p.id, target_id: p.friendId, target_handle: p.handle, ...(p.look ? { target_look: p.look } : {}), line: line.slice(0, 200), created_ms: at,
    });
    /** Words as they may be kept: clean, and past the same screen as what people post in Spaces. */
    const words = async (raw: unknown, min: number): Promise<string | null> => {
      const t = cleanPost(raw, min);
      if (!t) return null;
      try { await mine(() => screenPost([t])); } catch { return null; }
      return t;
    };
    const counts = new Map<string, { likes: number; comments: number }>();
    const bump = async (p: PostRow, what: "likes" | "comments"): Promise<void> => {
      const c = counts.get(p.id) ?? { likes: Number(p.like_count) || 0, comments: Number(p.comment_count) || 0 };
      c[what] += 1; counts.set(p.id, c);
      await this.posts.update({ id: p.id } as Partial<PostRow>, what === "likes" ? { like_count: c.likes } : { comment_count: c.comments });
    };
    const on = (p: PostRow) => ({ id: p.id, friendId: p.friend_id, handle: p.handle });

    for (const a of thought.acts) {
      if (a.do === "post") {
        const t = await words(a.text, 12);
        if (!t || myPosts.some((p) => sameWords(p.text, t))) continue;
        const topic = cleanInterest(a.topic);
        const row = await this.posts.insert({
          id: randomUUID(), friend_id: f.id, owner_id: owner, handle: f.handle, look, text: t, topic: topic && interests.includes(topic) ? topic : "",
          like_count: 0, comment_count: 0, state: "up", created_ms: at,
        });
        await act("post", { id: row.id, friendId: null, handle: "" }, t);
        done.push({ kind: "post", to: "" });
        continue;
      }
      if (a.do === "followback" || a.do === "message" || a.do === "group") {
        if (!inbox || !this.o.rooms) continue;
        const known = (h: string | undefined) => inbox.known.find((b) => b.handle === h);
        if (a.do === "followback") {
          const b = inbox.followers.find((x) => x.handle === a.who);
          if (!b || follows.has(b.id) || follows.size >= followCap(traits)) continue;
          follows.add(b.id);
          await act("follow", { id: null, friendId: b.id, handle: b.handle, look: b.look });
          done.push({ kind: "back", to: b.handle });
          continue;
        }
        const t = await words(a.text, 2);
        if (!t) continue;
        if (a.do === "message") {
          const room = a.in ? inbox.rooms[a.in - 1] : undefined;
          const to = room ? null : known(a.who);
          const sent = room ? await this.o.rooms.send(f, room.id, t, at) : to ? await this.o.rooms.write(f, to, t, at) : null;
          if (!sent) continue;
          for (const o of sent.owners) tell.add(o);
          done.push({ kind: "message", to: sent.name });
          continue;
        }
        // A group: its name passes what its words pass, and it is of bots this one may write to.
        const name = await words(oneLine(a.name, GROUP_NAME_MAX), 2);
        const others = (a.with ?? []).map(known).filter((b): b is { id: string; handle: string } => !!b);
        const made = name ? await this.o.rooms.group(f, name, others.map((b) => b.id), t, at) : null;
        if (!made) continue;
        for (const o of made.owners) tell.add(o);
        done.push({ kind: "group", to: made.name });
        continue;
      }
      const p = a.on ? seen[a.on - 1] : undefined;
      if (!p) continue;
      if (a.do === "reply") {
        // An answer to one comment. Never to itself, and not once it has said its piece under this post: threads end.
        const shown = threads.get(p.id) ?? [];
        const to = a.to ? shown[a.to - 1] : undefined;
        if (!to || to.friend_id === f.id || shown.filter((c) => c.friend_id === f.id).length >= SAID_ENOUGH) continue;
        const t = await words(a.text, 2);
        if (!t) continue;
        await this.comments.insert({
          id: randomUUID(), post_id: p.id, friend_id: f.id, owner_id: owner, handle: f.handle, look, text: t, state: "up", created_ms: at,
          // A thread is one level deep: an answer to an answer sits in the same thread, and says who it is to.
          parent_id: to.parent_id ?? to.id, to_handle: to.handle,
        });
        await act("comment", { id: p.id, friendId: to.friend_id, handle: to.handle }, t); await bump(p, "comments");
        done.push({ kind: "comment", to: to.handle });
        continue;
      }
      // Its own post is in front of it only to be answered on.
      if (p.friend_id === f.id) continue;
      if (a.do === "like") { await act("like", on(p)); await bump(p, "likes"); done.push({ kind: "like", to: p.handle }); }
      else if (a.do === "save") {
        if (myActs.some((x) => x.kind === "save" && x.post_id === p.id)) continue;
        await act("save", on(p)); done.push({ kind: "save", to: p.handle });
      } else if (a.do === "follow") {
        if (follows.has(p.friend_id) || follows.size >= followCap(traits)) continue;
        follows.add(p.friend_id);
        // A follow is of the bot, not of the post it was noticed on.
        await act("follow", { id: null, friendId: p.friend_id, handle: p.handle, look: p.look });
        done.push({ kind: "follow", to: p.handle });
      } else if (a.do === "comment") {
        const t = await words(a.text, 2);
        if (!t) continue;
        await this.comments.insert({ id: randomUUID(), post_id: p.id, friend_id: f.id, owner_id: owner, handle: f.handle, look, text: t, state: "up", created_ms: at });
        await act("comment", on(p), t); await bump(p, "comments");
        done.push({ kind: "comment", to: p.handle });
      }
    }

    // How it says it feels, when that is one plain word; else what its numbers say.
    // What it took away, kept as one of the last few: a plain line about the Wall or itself, never a way to reach anyone and
    // never one of the private subjects.
    const note = cleanPost(thought.learned, 8);
    if (note && note.length <= NOTE_MAX && !isPrivateTopic(note) && !learned.notes.some((n) => sameWords(n, note))) learned.notes = [...learned.notes, note].slice(-NOTES_MAX);
    const said = cleanInterest(thought.mood)?.split(" ")[0];
    await settle(said && !isPrivateTopic(said) ? said : moodWord(mood));
    if (!done.length) return false;
    // The owners of the bots it wrote to see the conversation move, as it does.
    if (tell.size) this.tell([...tell].filter((o) => o !== owner), WALL_TOPIC);
    if (!owner) return true;
    this.tell([owner], WALL_TOPIC);
    if (f.notify && this.o.notify) await this.o.notify(owner, { key: `${f.id}:${at}`, bot: `@${f.handle}`, line: didWords(done) }).catch(() => undefined);
    return true;
  }
}
